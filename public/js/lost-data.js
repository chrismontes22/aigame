// Lost things hidden around the meadow that the player can find and return to their owners.
// Shared by the game (3D models, hiding spots, quest list) and the Worker (how the prompts describe them),
// so both always agree. Returning one is the biggest single kindness in the game (affinity +2 to +3).
export const LOST = {
  cog: {
    owner: 'quill',
    icon: '⚙️',
    name: "Quill's lost brass cog",
    short: 'brass cog',
    toast: 'A shiny brass cog! Quill has been looking for this...',
    sparkle: '#fff3a0',
  },
  compass: {
    owner: 'mags',
    icon: '🧭',
    name: "Mags's old adventuring compass (forty years of adventures, then she lost it in her own meadow)",
    short: 'old adventuring compass',
    toast: 'A battered brass compass with an M scratched on the back. Mags must have lost it.',
    sparkle: '#bff7e6',
  },
  spyglass: {
    owner: 'mags',
    icon: '🔭',
    name: "Mags's trusty spyglass from her adventuring days",
    short: 'trusty spyglass',
    toast: 'An old brass spyglass, dented from a hundred adventures. This must be Mags’s!',
    sparkle: '#bff7e6',
  },
  spoon: {
    owner: 'biscuit',
    icon: '🥄',
    name: "Biscuit's lucky wooden spoon (she says every good batter needs it)",
    short: 'lucky wooden spoon',
    toast: 'A wooden spoon with tiny hearts painted on it. Biscuit’s lucky spoon!',
    sparkle: '#ffd1e6',
  },
};
export const LOST_IDS = Object.keys(LOST);

// Where lost things can turn up (each one picks its own spot at random; a thing tossed in the pond washes
// up at another one). Kept clear of trees, rocks and houses by world.js.
export const LOST_SPOTS = [
  [-21, -13], [21, 15], [6, -21], [-24, 4], [17, 20], [-6, 24],
  [-15, -20], [12, -23], [25, -12], [26, 8], [10, 24], [-17, 21],
];
