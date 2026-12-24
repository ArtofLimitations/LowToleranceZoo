export const KEY_TYPES = Object.freeze(['small', 'large', 'big', 'gold', 'silver', 'master']);

export function normalizeKeyType(keyType) {
    const normalized = typeof keyType === 'string' ? keyType.trim().toLowerCase() : '';
    return KEY_TYPES.includes(normalized) ? normalized : KEY_TYPES[0];
}

export function addKeyToStats(stats, keyType, amount = 1) {
    const normalizedType = normalizeKeyType(keyType);
    const numericAmount = Number(amount);
    const increment = Number.isFinite(numericAmount) ? numericAmount : 1;

    if (!stats.keysByType || typeof stats.keysByType !== 'object') {
        stats.keysByType = {};
    }

    const typeCount = (Number(stats.keysByType[normalizedType]) || 0) + increment;
    stats.keysByType[normalizedType] = typeCount;
    stats.keys = (Number(stats.keys) || 0) + increment;

    return { keyType: normalizedType, typeCount, total: stats.keys };
}

export function consumeKeyFromStats(stats, keyType) {
    const normalizedType = normalizeKeyType(keyType);
    const inventory = stats.keysByType && typeof stats.keysByType === 'object'
        ? stats.keysByType
        : {};
    const typeCount = Number(inventory[normalizedType]) || 0;
    const total = Number(stats.keys) || 0;

    if (typeCount > 0 && total > 0) {
        inventory[normalizedType] = typeCount - 1;
        stats.keys = Math.max(0, total - 1);
        stats.keysByType = inventory;
        return true;
    }

    const typedTotal = KEY_TYPES.reduce(
        (sum, type) => sum + Math.max(0, Number(inventory[type]) || 0),
        0
    );
    const untypedLegacyKeys = Math.max(0, total - typedTotal);
    if (normalizedType === KEY_TYPES[0] && untypedLegacyKeys > 0) {
        stats.keys = total - 1;
        stats.keysByType = inventory;
        return true;
    }

    return false;
}

export let defaultPlayerStats = {
    name: "Player",
    x: 10,
    y: 10,
    width: 32,
    height: 32,
    oldX: 10,
    oldY: 10,
    layer: 2,
    stepSize: 0.5,
    hidden: false,
    transported: false,
    locked: false,
    canShoot: true,
    maxBullets: 256,
    justInteracted: false,
    flashRed: false,
    flashTimer: 0,
    attack: 10,
    defense: 5,
    speed: 5,
    level: 1,
    experience: 0,
    experienceToNextLevel: 100,
    gameOver: false,
    // Player-specific weapon ownership and equipped state
    weapons: {
        owned: {
            // Weapon ID -> per-player data (e.g., ammo)
            pistol: { ammo: 24 }
        },
        equipped: "pistol" // Default selected weapon
    },

    inventory: [],
    equipped: {
        weapon: null,
        armor: null
    },
    stats: {
        health: 100,
        coin: 0,
        ammo: 0,
        score: 0,
        lives: 3,
        keys: 0,
        keysByType: {}
    }
};