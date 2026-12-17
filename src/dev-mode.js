// Ferramentas de dev/Lab só aparecem com ?dev=1 na URL.
// Jogador comum nunca vê painel debug nem o ritmo Lab 40x.
export function isDevMode() {
  try {
    return new URLSearchParams(window.location.search).get('dev') === '1';
  } catch {
    return false;
  }
}
