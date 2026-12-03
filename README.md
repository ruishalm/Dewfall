# Dewfall

> Jogo lento e contemplativo em voxel 3D sobre transformar uma bacia árida em um ecossistema vivo — cavando canais d'água, equilibrando vento, sombra, seca e fogo até o primeiro orvalho cair ao amanhecer.

Desenvolvido sobre a engine **3Dish** (HTML5 Canvas 2D *sprite stacking*, sem WebGL) como **Mobile-First PWA** em **Vite + Vanilla JS/TS** modular, com arquitetura desacoplada entre simulação determinística (`sim/`), renderização voxel e backend **Online-First resiliente** no Firebase (`play-dewfall`).

- **App / Hosting (Firebase `play-dewfall`):** [https://play-dewfall.web.app](https://play-dewfall.web.app)

---

## Visão Geral

- **Escala do mapa:** bacia árida cercada por paredões rochosos (`1080×1080` unidades).
- **Relógio contínuo sem punição:** ciclo dia/noite completo onde sol e vento evaporam umidade durante o dia e o **orvalho (*dewfall*)** condensa nas áreas sombreadas ao amanhecer (com descanso opcional em fogueiras/abrigos).
- **Ciclo termohídrico físico:**
  `Água / Valetas` → `Umidade` → `Sombra & Quebra-vento` → `Orvalho & Chuva`
  em tensão constante com `Vento seco` → `Capim seco` → `Fogo advectado pelo vento` → `Aceiros úmidos` → `Cinzas + Água = Adubo fértil`.
- **Três modos via presets de dificuldade:**
  - **Suave — Fronteira Medieval *(Contemplativo)*:** sem game over; foco em vila e ofícios.
  - **Clássico — Primitivo *(Artesanal · 1º Vertical Slice)*:** cabanas de palha/barro, fogo e risco de colapso ecológico.
  - **Severo — Pós-Apocalíptico *(Sobrevivência)*:** tempestades severas, ruínas reaproveitáveis e gestão de hidratação/abrigo do viajante.
- **Mecânica de Vestígios (*Remains*):** caso o vale sucumba (*"O tempo reclama seus vestígios."*), é possível recomeçar décadas depois no **mesmo mapa**, herdando cabanas queimadas, fogueiras e valetas soterradas como ruínas reais na paisagem.

- **Arquitetura & Backend (`play-dewfall`):**
  - **Mobile-First PWA:** **Vite + Vanilla JS/TS** modular (zero React no loop `60 FPS`), controles por toque + layout responsivo.
  - **Online-First resiliente (Firebase):** **Firebase Hosting** (`https://play-dewfall.web.app`), **Firebase Auth** (Login Anônimo + Google Sign-In) e **Cloud Firestore** (saves/eras, Vestígios assíncronos e presets musicais) com fila nativa do SDK para piscadas curtas de 4G.
  - **IA de Diálogo (`Caminho A`):** proxy leve em **Cloud Run** com **Gemini Flash-Lite** + **Mini-RAG (`worldFacts`)** e fallback local sem travar durante queda de sinal.

---

## Estrutura Inicial do Repositório

```text
Dewfall/
├── docs/
│   └── gdd/
│       └── dewfall.md          # Game Design Document v2.4 (visão, sistemas, módulos e arquitetura)
├── prototypes/
│   └── music-lab.html          # Laboratório interativo de música procedural matemática
├── .gitignore
└── README.md
```

---

## Documentação e Protótipos

- [GDD Completo — docs/gdd/dewfall.md](docs/gdd/dewfall.md)
- [Laboratório Musical — prototypes/music-lab.html](prototypes/music-lab.html)
