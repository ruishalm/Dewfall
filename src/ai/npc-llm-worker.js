import { pipeline, env } from '@huggingface/transformers';

const DEFAULT_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
const MAX_RUNAWAY_CHARS = 768;

env.allowLocalModels = false;
env.useBrowserCache = true;

const isMobileWorker = typeof navigator !== 'undefined' && (
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
    (Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory <= 4)
);
if (isMobileWorker && env?.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
}

let generator = null;
let loadingPromise = null;
let loadingModelId = null;
let activeModelId = null;
let activeDevice = null;
let sessionVersion = 0;

async function canUseWebGPU() {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
        return false;
    }
    try {
        const adapter = await navigator.gpu.requestAdapter();
        return Boolean(adapter);
    } catch {
        return false;
    }
}

function createProgressCallback() {
    const lastProgressByFile = new Map();
    return (info) => {
        if (!info || typeof info.progress !== 'number' || Number.isNaN(info.progress)) {
            return;
        }
        const file = typeof info.file === 'string' ? info.file : '';
        const progress = Math.max(0, Math.min(100, Math.round(info.progress)));
        if (lastProgressByFile.get(file) === progress) {
            return;
        }
        lastProgressByFile.set(file, progress);
        self.postMessage({
            type: 'status',
            status: 'loading',
            progress,
            file,
        });
    };
}

async function loadPipelineWithFallback(modelId) {
    if (!isMobileWorker && await canUseWebGPU()) {
        try {
            const pipe = await pipeline('text-generation', modelId, {
                device: 'webgpu',
                dtype: 'q4',
                progress_callback: createProgressCallback(),
            });
            return { pipe, device: 'webgpu' };
        } catch {
            // Fall back to WASM if WebGPU initialization or shader compilation fails.
        }
    }

    const pipe = await pipeline('text-generation', modelId, {
        device: 'wasm',
        dtype: 'q4',
        progress_callback: createProgressCallback(),
    });
    return { pipe, device: 'wasm' };
}

async function disposePipeline(pipe) {
    if (typeof pipe?.dispose === 'function') {
        await pipe.dispose().catch(() => {});
    }
}

async function preload(modelId = DEFAULT_MODEL_ID) {
    const targetModelId = modelId || DEFAULT_MODEL_ID;

    if (generator && activeModelId === targetModelId) {
        return generator;
    }

    if (loadingPromise && loadingModelId === targetModelId) {
        return loadingPromise;
    }

    if (generator && activeModelId !== targetModelId) {
        const previous = generator;
        generator = null;
        activeModelId = null;
        activeDevice = null;
        await disposePipeline(previous);
    }

    const currentVersion = sessionVersion;
    loadingModelId = targetModelId;

    loadingPromise = (async () => {
        try {
            const { pipe, device } = await loadPipelineWithFallback(targetModelId);

            if (currentVersion !== sessionVersion) {
                await disposePipeline(pipe);
                return null;
            }

            generator = pipe;
            activeModelId = targetModelId;
            activeDevice = device;
            self.postMessage({ type: 'status', status: 'ready', device });
            return generator;
        } catch (err) {
            if (currentVersion === sessionVersion) {
                self.postMessage({
                    type: 'status',
                    status: 'error',
                    error: String(err?.message || err),
                });
            }
            throw err;
        } finally {
            if (currentVersion === sessionVersion) {
                loadingPromise = null;
                loadingModelId = null;
            }
        }
    })();

    return loadingPromise;
}

function extractAssistantReply(generated, maxNewTokens) {
    let raw = '';

    if (Array.isArray(generated)) {
        const assistantMsg =
            [...generated].reverse().find((msg) => msg?.role === 'assistant') ??
            generated[generated.length - 1];
        const content = assistantMsg?.content;
        if (typeof content === 'string') {
            raw = content;
        } else if (Array.isArray(content)) {
            raw = content
                .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
                .join('');
        } else if (content != null) {
            raw = String(content);
        }
    } else if (typeof generated === 'string') {
        raw = generated;
    }

    let text = raw.trim();
    const maxChars = Math.max(MAX_RUNAWAY_CHARS, (Number(maxNewTokens) || 96) * 8);
    if (text.length > maxChars) {
        const sliced = text.slice(0, maxChars);
        const lastSpace = sliced.lastIndexOf(' ');
        text = (lastSpace > maxChars * 0.7 ? sliced.slice(0, lastSpace) : sliced).trim();
    }

    return text;
}

async function unload() {
    sessionVersion += 1;
    const previous = generator;
    generator = null;
    loadingPromise = null;
    loadingModelId = null;
    activeModelId = null;
    activeDevice = null;
    await disposePipeline(previous);
    self.postMessage({ type: 'status', status: 'unloaded' });
}

self.onmessage = async (event) => {
    const msg = event?.data;
    if (!msg || typeof msg.type !== 'string') {
        return;
    }

    switch (msg.type) {
        case 'preload': {
            try {
                const alreadyReady = Boolean(generator && activeModelId === (msg.modelId || DEFAULT_MODEL_ID));
                await preload(msg.modelId);
                if (alreadyReady) {
                    self.postMessage({ type: 'status', status: 'ready', device: activeDevice });
                }
            } catch {
                // Status error already emitted in preload().
            }
            break;
        }
        case 'generate': {
            const { requestId, messages, maxNewTokens = 96 } = msg;
            try {
                const pipe = await preload(msg.modelId);
                if (!pipe) {
                    throw new Error('Pipeline unloaded before generation');
                }
                const cappedTokens = Math.min(Math.max(16, Number(maxNewTokens) || 64), 64);
                const out = await pipe(messages, {
                    max_new_tokens: cappedTokens,
                    temperature: 0.42,
                    top_p: 0.85,
                    do_sample: true,
                    repetition_penalty: 1.12,
                });
                const text = extractAssistantReply(out?.[0]?.generated_text, cappedTokens);
                self.postMessage({ type: 'result', requestId, text });
            } catch (err) {
                self.postMessage({
                    type: 'error',
                    requestId,
                    error: String(err?.message || err),
                });
            }
            break;
        }
        case 'unload': {
            await unload();
            break;
        }
        default:
            break;
    }
};
