export const FAUNA_CATEGORIES = {
  village_pet: { id: 'village_pet', name: 'Bichos da Vila', icon: '🐱' },
  insect: { id: 'insect', name: 'Insetos', icon: '🦋' },
  aquatic: { id: 'aquatic', name: 'Aquáticos', icon: '🐟' },
  desert: { id: 'desert', name: 'Deserto & Tocas', icon: '🦎' },
  bird_mammal: { id: 'bird_mammal', name: 'Aves & Mamíferos', icon: '🦊' }
};

export const CAT_VARIANTS = ['calico', 'orange', 'tuxedo', 'black', 'siamese', 'gray'];
export const CHICKEN_VARIANTS = ['white', 'brown', 'red'];

export const FAUNA_CATALOG = [
  { id: 'cat', name: 'Gatinho da Vila', icon: '🐱', category: 'village_pet', minEra: 1, activeTime: 'any', habitat: 'Cabanas & fogueiras', role: 'Passeia pela vila e faz companhia' },
  { id: 'chicken', name: 'Galinha Caipira', icon: '🐔', category: 'village_pet', minEra: 1, activeTime: 'day', habitat: 'Terreiros & roças', role: 'Cisca perto das cabanas de dia' },
  { id: 'beetle', name: 'Escaravelho das Dunas', icon: '🪲', category: 'insect', minEra: 1, activeTime: 'day', habitat: 'Areia & dunas', role: 'Revira o solo seco' },
  { id: 'firefly', name: 'Vaga-lume', icon: '✨', category: 'insect', minEra: 1, activeTime: 'night', habitat: 'Arbustos & oásis', role: 'Ilumina as noites úmidas' },
  { id: 'moth', name: 'Mariposa de Tocha', icon: '🦋', category: 'insect', minEra: 1, activeTime: 'night', habitat: 'Fogueiras & tochas', role: 'Visitante noturna do fogo' },
  { id: 'butterfly', name: 'Borboleta Dourada', icon: '🦋', category: 'insect', minEra: 2, activeTime: 'day', habitat: 'Arbustos floridos', role: 'Espalha pólen e alegria' },
  { id: 'bee', name: 'Abelha Polinizadora', icon: '🐝', category: 'insect', minEra: 2, activeTime: 'day', habitat: 'Flores & canteiros', role: 'Poliniza roças e frutíferas' },
  { id: 'dragonfly', name: 'Libélula do Oásis', icon: '🪰', category: 'insect', minEra: 2, activeTime: 'day', habitat: 'Espelho d’água', role: 'Guardiã das águas limpas' },
  { id: 'ladybug', name: 'Joaninha', icon: '🐞', category: 'insect', minEra: 3, activeTime: 'day', habitat: 'Capim & folhas', role: 'Protege brotos jovens' },
  { id: 'grasshopper', name: 'Gafanhoto Verde', icon: '🦗', category: 'insect', minEra: 3, activeTime: 'day', habitat: 'Capim alto', role: 'Salta entre a relva viva' },
  { id: 'fish', name: 'Peixinho do Oásis', icon: '🐟', category: 'aquatic', minEra: 2, activeTime: 'any', habitat: 'Água funda', role: 'Sinal de aquífero saudável' },
  { id: 'frog', name: 'Perereca da Margem', icon: '🐸', category: 'aquatic', minEra: 3, activeTime: 'any', habitat: 'Margens úmidas', role: 'Canta ao entardecer no wadi' },
  { id: 'turtle', name: 'Cágado do Wadi', icon: '🐢', category: 'aquatic', minEra: 3, activeTime: 'day', habitat: 'Pedras da margem', role: 'Toma sol nas margens rasas' },
  { id: 'lizard', name: 'Calango do Sertão', icon: '🦎', category: 'desert', minEra: 1, activeTime: 'day', habitat: 'Pedras & areia quente', role: 'Morador pioneiro das dunas' },
  { id: 'snake', name: 'Cobra-cipó Mansa', icon: '🐍', category: 'desert', minEra: 2, activeTime: 'day', habitat: 'Arbustos & rochas', role: 'Equilibra insetos no oásis' },
  { id: 'armadillo', name: 'Tatuzinho-bola', icon: '🦔', category: 'desert', minEra: 3, activeTime: 'any', habitat: 'Solo fértil', role: 'Afofa a terra ao redor' },
  { id: 'hare', name: 'Preá do Mato', icon: '🐇', category: 'desert', minEra: 4, activeTime: 'day', habitat: 'Capim & moitas', role: 'Corre ágil entre os canteiros' },
  { id: 'songbird', name: 'Bem-te-vi Dispersor', icon: '🐦', category: 'bird_mammal', minEra: 1, activeTime: 'day', habitat: 'Copas de árvores', role: 'Semeia árvores à distância' },
  { id: 'owl', name: 'Coruja Noturna', icon: '🦉', category: 'bird_mammal', minEra: 4, activeTime: 'night', habitat: 'Árvores adultas', role: 'Vigia o vale sob o luar' },
  { id: 'heron', name: 'Garça do Oásis', icon: '🦢', category: 'bird_mammal', minEra: 5, activeTime: 'day', habitat: 'Lagoas & rio vivo', role: 'Embaixadora das águas cheias' },
  { id: 'fennec', name: 'Raposa Feneco', icon: '🦊', category: 'bird_mammal', minEra: 5, activeTime: 'any', habitat: 'Bordas do bosque', role: 'Tímida — observa de longe' }
];

export function faunaById(id) {
  return FAUNA_CATALOG.find((f) => f.id === id) || null;
}

export function discoverFauna(world, speciesId) {
  if (!world || !speciesId) return false;
  if (!FAUNA_CATALOG.some((f) => f.id === speciesId)) return false;
  if (!Array.isArray(world.discoveredFauna)) {
    world.discoveredFauna = [];
  }
  if (world.discoveredFauna.includes(speciesId)) return false;
  world.discoveredFauna.push(speciesId);
  return true;
}
