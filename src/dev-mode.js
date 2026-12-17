// Ferramentas de dev/Lab só aparecem com ?dev=1 na URL.
// Jogador comum nunca vê o botão Amanhecer nem painel debug.
export function isDevMode() {
  try {
    return new URLSearchParams(window.location.search).get('dev') === '1';
  } catch {
    return false;
  }
}
