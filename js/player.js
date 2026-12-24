import { loadCombinedData, loadWorld, loadLtz } from './file.js';
import { getDataFromSheet, getSpriteSheet, replaceSpriteSheet } from './sprite-sheet.js';
import { drawSprite, drawPlayerSprite, drawSpriteImage, getSprite } from './sprite.js';
import { createBullet, deactivateAllBullets, weaponDefinitions } from './weapons.js';
import { addKeyToStats, consumeKeyFromStats, defaultPlayerStats, normalizeKeyType } from './player-stats.js';
import { parseHexColor, loadObjectsFromGameData, createBoardScriptObject, resolveLabel, convertDirections, adjustStat, calculateSeekDirection, calculateBulletPosition, worldSaveData, scriptMixins, defaultStatusMessageStyle, messageStylePresets, evaluateIfCondition, resolveNumericArg, resolveLetValue, RESERVED_FLAG_WORDS, defaultDialogStyle, validTypes } from './object-functions.js';
import { startTileAnimation, updateAnimations } from './animations.js';
import {
    playAudio,
    stopAudio,
    stopAllAudio,
    pauseAudio,
    resumeAudio,
    togglePauseAudio,
    setMasterVolume,
    getMasterVolume,
    setMuted,
    toggleUserMute,
    unlockAudio,
    isAudioUnlocked,
    isMusicPlaying,
    getCurrentMusicKey,
    unloadAllAudio,
} from './audio.js';

// Canvas Configurations
const displayWidth = 1153;
const displayHeight = 800;
const canvas = document.getElementById('lowToleranceCanvas');
const scale = 1;
canvas.style.width = displayWidth + 'px';
canvas.style.height = displayHeight + 'px';
canvas.width = displayWidth * scale;
canvas.height = displayHeight * scale;
const ctx = canvas.getContext('2d', { alpha: false });
ctx.imageSmoothingEnabled = false;

// Game configurations
let placedSprites = {};
const tileSizeX = 32;                // Single tile size
const tileSizeY = 32;
const tilesX = 36;                   // Board width and height
const tilesY = 25;
const hiddenLayers = new Set();      // Set to hold hidden layers
const keys = {};                     // Hold key states
const offscreenTile = new OffscreenCanvas(tileSizeX, tileSizeY);
const offscreenCtx = offscreenTile.getContext('2d');
const layerCanvases = {};            // Stores canvases for layers
const layerContexts = {};            // Stores 2D contexts for layers
let placedObjects = {};              // Stores objects on the board
let placedPassages = {};             // Stores passages on the board
let gamePaused = false;              // Game pause state
let playerPaused = false;            // Player pause state
let bulletArray = [];
let shiftAiming = false;             // When true, arrows aim+shoot without moving
const scriptGlobals = {};            // Global variables for scripts
const spriteCache = {};              // Cache for sprites to avoid redundant redrawing
const scriptFlags = {};              // Stores all set flags as { flagName: true }
const boardScriptSpatialCommands = new Set([
    'move', 'moveto', 'step', 'push', 'try',
    'change', 'changesprite', 'changecolor', 'color', 'sprite', 'become',
    'shoot', 'die'
]);

// Timing
let fps = 60;
let lastTime = 0;                    // Timing variables
let moveSpeed = 80;                  // Pixels per second
let accumulatedTime = 0;

// board variables
let currentBoard = 2;                // Current board number
let boards = {};
let boardData = {};                  // Stores metadata for each board
let boardEntryPositions = {};
let loaded = false;
let nightMode = true;

// World variables
let world = {};                      // World object
let worldObjects = {};               // Stores objects for all boards
let worldBoardObjects = {};           // Stores board script actors for all boards
let boardScriptObject = null;        // Board script actor for the active board
let worldPassages = {};              // Stores passages for all boards
let worldData = {};                  // Stores world-level settings
// Retained from the world file for future animation playback support.
let animationSettings = { definitions: [], fps: 6, playbackMode: 'forward' };

// Player variables
let player = structuredClone(defaultPlayerStats); // Player object
let playerStats = structuredClone(defaultPlayerStats);
//let stats = playerStats;
const stepSize = player.stepSize;    // Step size for player movement
let mouseNavigation = null;
const mouseNavigationRetryInterval = 350;

// Resolve the currently equipped weapon to a concrete config with safe defaults
function getEquippedWeaponConfig() {
    const equippedId = player.weapons?.equipped || 'pistol';
    const def = weaponDefinitions[equippedId] || weaponDefinitions.pistol || {};
    return {
        id: equippedId,
        speed: def.speed ?? 16,
        color: def.color ?? 'white',
        size: def.projectileSize ?? 8,
        damage: def.damage ?? 1,
        fireRate: def.fireRate ?? 0
    };
}

// File info
export let filename = ''; // ############ File to load ###############

let currentDialogStyle = defaultDialogStyle;

function mergeCssStrings(baseCss, extraCss) {
    const toMap = (css) =>
        css.split(';')
            .map(part => part.trim())
            .filter(Boolean)
            .reduce((acc, decl) => {
                const [prop, ...valueParts] = decl.split(':');
                if (!prop || !valueParts.length) return acc;
                acc[prop.trim().toLowerCase()] = valueParts.join(':').trim();
                return acc;
            }, {});
    const baseMap = toMap(baseCss);
    const extraMap = toMap(extraCss);
    return Object.entries({ ...baseMap, ...extraMap })
        .map(([prop, value]) => `${prop}:${value}`)
        .join(';');
}

function applyDialogStyle() {
    const dialogEl = document.getElementById('dialog-box');
    if (dialogEl) dialogEl.style.cssText = currentDialogStyle;
}

// #################################################
// ############ Main animation function ############
// #################################################

export function animateGame(currentTime) {
    if (gamePaused || playerPaused) return; // Stop the loop when the game is paused

    const deltaTime = currentTime - lastTime;

    if (deltaTime > 1000 / fps) { // 60 FPS cap
        // Update the position based on the speed and deltaTime
        lastTime = currentTime;

        //position += speed * (deltaTime / 1000) * 60;
        updateBullets();
        updateObjects(deltaTime);
        updatePlayer(deltaTime);

        //if (loaded) renderLayersToMainCanvas();
        //else drawDefaultTitleScreen();
        renderLayersToMainCanvas();

        if (player.flashRed) {
            player.flashTimer -= deltaTime;
            if (player.flashTimer <= 0) {
                player.flashRed = false;
                player.flashTimer = 0;
            }
        }

    }

    // Loop the animation
    requestAnimationFrame(animateGame);
}

// ############ End of main animation function ############ 

// ###########################################
// ############ Drawing functions ############
// ###########################################

function updateBullets() {

    bulletArray.forEach((bullet, index) => {

        bullet.update();

        renderLayersToMainCanvas();
        if (!canMoveTo(bullet.x / 32, bullet.y / 32, bullet)) bullet.active = false;

        // Remove bullets that are inactive
        if (!bullet.active) {
            bulletArray.splice(index, 1);
            renderLayersToMainCanvas();
        }
    });
    bulletArray = bulletArray.filter(bullet => bullet.active);
}

function getLayerCanvas(layer) {
    if (!layerCanvases[layer]) {
        // Create OffscreenCanvas for the layer
        layerCanvases[layer] = new OffscreenCanvas(tilesX * tileSizeX, tilesY * tileSizeY);
        layerContexts[layer] = layerCanvases[layer].getContext('2d');
    }
    return layerContexts[layer];
}

function drawBoard() {
    const sortedLayers = [1, 2, 3];

    for (const layer of sortedLayers) {
        const ctx = getLayerCanvas(layer);

        // CLEAR OFFSCREEN CANVAS BEFORE DRAWING
        ctx.clearRect(0, 0, layerCanvases[layer].width, layerCanvases[layer].height);

        Object.keys(placedSprites)
            .map(key => {
                const [l, x, y] = key.split(',').map(Number);
                return { l, x, y, ...placedSprites[key] };
            })
            .filter(sprite => sprite.l === layer && sprite.type !== 'passage' && sprite.type !== 'invisible') // Skip rendering passages
            .forEach(sprite => {
                if (sprite.type !== 'player') { // Skip player and invisible sprites
                    drawSpriteToCanvas(ctx, sprite.x, sprite.y, tileSizeX, tileSizeY, sprite.sprite, sprite.color);
                }
            });
        //console.log(`Layer ${layer} generated`);
    }
}

function updateTile(layer, x, y) {
    const ctx = getLayerCanvas(layer);

    // Clear only the affected tile instead of the whole layer
    ctx.clearRect(x * tileSizeX, y * tileSizeY, tileSizeX, tileSizeY);

    const spriteKey = `${layer},${x},${y}`;
    if (placedSprites[spriteKey]) {
        const sprite = placedSprites[spriteKey];
        // Never bake the player sprite into the layer canvases; player is drawn separately.
        if (sprite.type !== 'player') {
            drawSpriteToCanvas(ctx, x, y, tileSizeX, tileSizeY, sprite.sprite, sprite.color);
        }
        return;
    }
}

function renderLayersToMainCanvas() {
    //console.time('renderLayersToMainCanvas'); // Start timing
    ctx.clearRect(0, 0, canvas.width, canvas.height); // Clear the main canvas
    const sortedLayers = [1, 2, 3];

    for (const layer of sortedLayers) {
        if (hiddenLayers.has(layer)) {
            if (layer === player.layer) {
                drawPlayerAndBulletsToCanvas(); // Draw player and bullets on top of the player layer
            }
            continue; // <-- Skip hidden layers
        }

        if (layerCanvases[layer]) {
            ctx.save();
            ctx.globalAlpha = boardData[currentBoard]?.[`layer${layer}Opacity`] ?? 1; // Apply layer opacity if set
            ctx.drawImage(layerCanvases[layer], 0, 0);
            ctx.restore();
        } else {
            console.warn(`Layer ${layer} is missing!`); // Debugging
        }
        if (layer === player.layer) {
            drawPlayerAndBulletsToCanvas(); // Draw player and bullets on top of the player layer
        }
    }
    if (nightMode) {

        // 1. Draw the dark overlay
        ctx.save();
        ctx.globalCompositeOperation = "overlay";
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // "Cut out" light circles
        ctx.globalCompositeOperation = "divide"; // Use 'divide' to cut out light areas
        let cx = (player.x + 0.5) * tileSizeX;
        let cy = (player.y + 0.5) * tileSizeY;
        let grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 96);
        grad.addColorStop(0, "rgba(255,255,220,0.5)");   // Bright center
        grad.addColorStop(1, "rgba(255,255,220,0)");     // Fully transparent at edge

        ctx.beginPath();
        ctx.arc(cx, cy, 96, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // You can add more lights for torches, objects, etc. here
        ctx.restore();
    }

    //console.timeEnd('renderLayersToMainCanvas'); // End timing
}

function drawPlayerAndBulletsToCanvas() {
    ctx.save();
    if (!player.hidden) {
        ctx.shadowColor = "white";
        ctx.shadowBlur = 10;
        // Draw the player sprite
        ctx.drawImage(getCachedSprite(player.sprite, player.color), player.x * tileSizeX, player.y * tileSizeY);

        // Draw red tint if flashing
        if (player.flashRed) {
            offscreenCtx.clearRect(0, 0, tileSizeX, tileSizeY);
            offscreenCtx.drawImage(getSprite(player.sprite, player.color), 0, 0);

            offscreenCtx.globalCompositeOperation = "source-in";
            let alpha = Math.max(0, player.flashTimer / 200);
            offscreenCtx.globalAlpha = 0.5 * alpha;
            offscreenCtx.fillStyle = "red";
            offscreenCtx.fillRect(0, 0, tileSizeX, tileSizeY);
            offscreenCtx.globalAlpha = 1.0;
            offscreenCtx.globalCompositeOperation = "source-over";

            ctx.drawImage(offscreenTile, player.x * tileSizeX, player.y * tileSizeY);
        }
    }

    bulletArray.forEach(bullet => {
        bullet.draw();
    });
    ctx.restore();
}

function drawSpriteToCanvas(ctx, x, y, tileSizeX, tileSizeY, sprite, color) {
    drawSprite(x, y, tileSizeX, tileSizeY, sprite, color, ctx); // Draw sprite on given canvas
}

function clearTile(x, y) {
    ctx.clearRect(x * tileSizeX, y * tileSizeY, tileSizeX, tileSizeY);
}

function getSpriteCacheKey(spriteNum, color) {
    // Flatten color array for key (handles both [r,g,b,a],[r,g,b,a])
    return `${spriteNum}_${color.flat().join(',')}`;
}

function getCachedSprite(spriteNum, color) {
    const key = getSpriteCacheKey(spriteNum, color);
    if (spriteCache[key]) {
        return spriteCache[key];
    }
    // Use getSprite from sprite.js to build the sprite
    const spriteCanvas = getSprite(spriteNum, color);
    // Clone the canvas to avoid overwriting (if using OffscreenCanvas, you may need to create a new one)
    const off = new OffscreenCanvas(tileSizeX, tileSizeY);
    const offCtx = off.getContext('2d');
    offCtx.drawImage(spriteCanvas, 0, 0, tileSizeX, tileSizeY);
    spriteCache[key] = off;
    return off;
}

const titleScreenImage = new Image();
titleScreenImage.addEventListener('load', drawDefaultTitleScreen, { once: true });
titleScreenImage.addEventListener('error', () => {
    console.error('Failed to load title screen image:', titleScreenImage.src);
}, { once: true });
titleScreenImage.src = new URL('../assets/backgrounds/play-title.png', import.meta.url).href;

function drawDefaultTitleScreen() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (titleScreenImage.complete && titleScreenImage.naturalWidth > 0) {
        ctx.drawImage(titleScreenImage, 0, 0, canvas.width, canvas.height);
    }

    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = "top";
    ctx.font = "bold 20px Arial";
    ctx.fillStyle = "#ff0";
    ctx.fillText("Press F9 to load a world", canvas.width - 32, canvas.height - 190);

    ctx.font = "16px Arial";
    ctx.fillStyle = "#ccc";
    ctx.fillText("ARROW keys to move", canvas.width - 32, canvas.height - 154);
    ctx.fillText("SPACE / SHIFT to shoot", canvas.width - 32, canvas.height - 130);
    ctx.fillText("P to pause | F for console stats", canvas.width - 32, canvas.height - 106);
    ctx.fillText("R to force redraw", canvas.width - 32, canvas.height - 82);
    ctx.restore();
}

function canvasFade({ duration = 1000, color = 'black', direction = 'out', pauseDuringFade = true } = {}) { // Fades the canvas in or out and resolves when finished
    return new Promise(resolve => {
        const fadeOut = String(direction).toLowerCase() === 'out';
        const wasPaused = gamePaused;
        if (pauseDuringFade) gamePaused = true;

        const start = performance.now();

        // If we're fading in, start from a fully covered canvas
        if (!fadeOut) {
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
        }

        function frame(now) {
            const elapsed = now - start;
            const t = Math.min(elapsed / duration, 1);
            const alpha = fadeOut ? t : 1 - t;

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();

            if (t < 1) {
                requestAnimationFrame(frame);
            } else {
                if (pauseDuringFade && !wasPaused) {
                    gamePaused = false;
                    requestAnimationFrame(animateGame);
                }
                resolve();
            }
        }

        requestAnimationFrame(frame);
    });
}

// ##########################################
// ############ Object functions ############
// ##########################################

function updateObjects(deltaTime) {
    for (const obj of getCurrentScriptObjects()) {
        updateScriptObject(obj, deltaTime);
    }
}

const MAX_SCRIPT_COMMANDS_PER_UPDATE = 100;

function warnScriptCommandLimit(obj) {
    if (obj.scriptCommandLimitWarningShown) return;
    console.warn(`#script: Command limit reached for "${obj.name || obj.id}"; yielding until the next update.`);
    obj.scriptCommandLimitWarningShown = true;
}

function updateScriptObject(obj, deltaTime) {
    if (obj.resting) return;

    if (obj.waiting) {
        obj.waitTime -= deltaTime;
        if (obj.waitTime <= 0) obj.waiting = false;
        return;
    }

    obj.timeSinceLastMove += deltaTime;
    if (obj.timeSinceLastMove < obj.moveInterval) return;

    let commandsExecuted = 0;
    while (obj.scriptIndex < obj.script.length) {
        if (commandsExecuted >= MAX_SCRIPT_COMMANDS_PER_UPDATE) {
            warnScriptCommandLimit(obj);
            break;
        }
        commandsExecuted++;

        const command = obj.script[obj.scriptIndex];
        if (obj.scriptIndex === undefined) {
            console.error("Error: scriptIndex is undefined for object", obj.name || obj.id);
            break;
        }
        executeObjectCommand(obj, command);

        if (command.type === "command" && command.name === "loop") {
            if (obj.labels[":loop"] !== undefined) {
                obj.scriptIndex = obj.labels[":loop"];
                continue;
            } else {
                break;
            }
        }

        if (command.blocking || obj.waiting) {
            obj.scriptIndex++;
            break;
        }
        obj.scriptIndex++;
    }

    if (obj.scriptIndex >= obj.script.length) obj.resting = true;
    obj.timeSinceLastMove = 0;
}

function getCurrentScriptObjects() {
    const objects = Object.values(placedObjects);
    if (boardScriptObject) objects.unshift(boardScriptObject);
    return objects;
}

function executeObjectCommand(obj, command) {
    if (
        obj.scope === "board" &&
        command.type === "command" &&
        boardScriptSpatialCommands.has(command.name)
    ) {
        console.warn(`#${command.name}: ignored in a board script because it has no sprite or location.`);
        return;
    }

    switch (command.type) {
        case "name":
            obj.name = command.value;
            break;
        case "scroll":
            gamePaused = true;
            showScrollBox(command.lines, obj);
            break;
        case "status":
            // Use the object's style (set via #message on that object)
            if (!obj.statusMessageStyle) obj.statusMessageStyle = { ...defaultStatusMessageStyle };
            showStatusMessage(command.text, obj.statusMessageStyle.duration, obj.statusMessageStyle);
            break;
        case "command":
            switch (command.name) {
                case "end":
                    obj.resting = true;
                    break;
                case "text": {
                    // Legacy #text command: display dialog and pause game
                    if (!command.args.length) {
                        console.warn("#text: No text provided.");
                        break;
                    }
                    const dialogText = command.args.join(" ");
                    gamePaused = true;
                    showDialog(dialogText, obj);
                    break;
                }

                // ************************************
                // IF command for conditional execution
                // ************************************
                case "if": {
                    console.log(`#if: Evaluating condition for object "${obj.name || obj.id}" with args:`, command.args);
                    const ifResult = evaluateIfCondition(command.args, player, scriptGlobals, scriptFlags);
                    if (!ifResult) break;
                    if (ifResult.conditionMet) {

                        if (ifResult.action.type === 'label') {
                            const labelKey = ifResult.action.value.startsWith(':') ? ifResult.action.value : ':' + ifResult.action.value;
                            const index = resolveLabel(obj, labelKey);
                            if (index !== null) {
                                obj.scriptIndex = index - 1; // -1 so next tick runs the label's first command
                            } else {
                                console.warn(`#if: Label "${labelKey}" not found.`);
                            }
                        } else if (ifResult.action.type === 'command') {
                            executeObjectCommand(obj, {
                                type: 'command',
                                name: ifResult.action.name,
                                args: ifResult.action.args,
                                blocking: false
                            });
                        }
                    }
                    break;
                }
                // Timing commands
                case "wait": {
                    const waitAmount = resolveNumericArg(command.args[0]);
                    obj.waitTime = (Number(waitAmount) * 50) || 50;
                    obj.waiting = true;
                    break;
                }
                case 'idle':
                case "sleep": {
                    const sleepAmount = resolveNumericArg(command.args[0]);
                    obj.waitTime = (Number(sleepAmount) * 1000) || 1000;
                    obj.waiting = true;
                    break;
                }
                case 'skip': // skip this cycle of the script (used in loops)
                    break;
                case "cycle": {
                    const cycleCount = resolveNumericArg(command.args[0]);
                    obj.moveInterval = ((Number(cycleCount) || 1) * (1000 / fps)); // n ticks
                    break;
                }
                // Looping and control flow
                case "loop":
                    if (obj.labels[":loop"] !== undefined) {
                        obj.scriptIndex = obj.labels[":loop"];
                    } else {
                        console.error("Error: Missing ':loop' label in script.");
                    }
                    break;
                case "restart":
                    obj.scriptIndex = 0;
                    obj.resting = false;
                    break;
                // Movement commands
                case "step": // STEP NEEDS TO COME BEFORE MOVE
                    // Set fullStep to true to use full-tile step
                    obj.fullStep = true;
                case "move": {
                    const moveParams = resolveMoveParams(obj, command.args);
                    if (!moveParams) {
                        console.warn(`Invalid direction "${command.args.join(' ')}" provided for #${command.name}`);
                        break;
                    }
                    moveObject(obj, moveParams.direction, obj.layer, moveParams.step);
                    break;
                }
                case "push": {
                    const moveParams = resolveMoveParams(obj, command.args);
                    if (!moveParams) {
                        console.warn(`Invalid direction "${command.args.join(' ')}" provided for #push`);
                        break;
                    }
                    // Enable a one-shot push attempt for this move
                    obj._attemptPushOnce = true;
                    moveObject(obj, moveParams.direction, obj.layer, moveParams.step);
                    break;
                }
                case "try": {
                    const moveParams = resolveMoveParams(obj, command.args);
                    if (!moveParams) {
                        console.warn(`Invalid direction "${command.args.join(' ')}" provided for #try`);
                        break;
                    }
                    const moved = moveObject(obj, moveParams.direction, obj.layer, moveParams.step);
                    if (moved) break;

                    const fallbackArgs = command.args.slice(moveParams.argsUsed);
                    if (!fallbackArgs.length) break;

                    const first = fallbackArgs[0];
                    if (first.startsWith(":")) {
                        const label = first;
                        const index = resolveLabel(obj, label);
                        if (index !== null) obj.scriptIndex = index - 1;
                        else console.warn(`#try: Label ${label} not found.`);
                    } else {
                        const fallbackCommand = {
                            type: "command",
                            name: first.toLowerCase(),
                            args: fallbackArgs.slice(1),
                            blocking: false
                        };
                        executeObjectCommand(obj, fallbackCommand);
                    }
                    break;
                }
                case "moveto":
                case "moveTo": {
                    // Support "#moveto 5 16", "#moveto 5,16", "#moveto 5, 16", and optional "force"
                    let targetX, targetY;
                    let force = false;
                    let args = command.args.slice();

                    // Check for 'force' as the last argument
                    if (args[args.length - 1] === 'force') {
                        force = true;
                        args = args.slice(0, -1); // Remove 'force' from args
                    }

                    if (args.length === 1 && args[0].includes(',')) {
                        [targetX, targetY] = args[0].split(',').map(s => resolveNumericArg(s.trim()));
                    } else if (args.length >= 2) {
                        targetX = resolveNumericArg(args[0].replace(',', '').trim());
                        targetY = resolveNumericArg(args[1].replace(',', '').trim());
                    }
                    if (
                        isNaN(targetX) || isNaN(targetY) ||
                        targetX < 0 || targetY < 0 || targetX >= tilesX || targetY >= tilesY
                    ) {
                        console.warn('Invalid arguments for #moveto. Expected two numbers.');
                        break;
                    }
                    let targetKey = `${obj.layer},${targetX},${targetY}`;
                    if (
                        (!force && placedObjects[targetKey] && placedObjects[targetKey].id !== obj.id) ||
                        (!force && placedSprites[targetKey]) ||
                        (placedSprites[targetKey] && placedSprites[targetKey].type === 'passage') ||
                        (placedSprites[targetKey] && placedSprites[targetKey].type === 'player')
                    ) {
                        console.warn(`Target tile (${targetX}, ${targetY}) is occupied by another object.`);
                        break; // Prevent moving to an occupied tile
                    }
                    // If force, destroy whatever is at the target location
                    if (force) {
                        if (placedObjects[targetKey]) delete placedObjects[targetKey];
                        if (placedSprites[targetKey]) delete placedSprites[targetKey];
                    }
                    // Move the object to the specified coordinates
                    let oldKey = `${obj.layer},${obj.x},${obj.y}`;
                    placedSprites[targetKey] = placedSprites[oldKey]; // Move sprite
                    placedObjects[targetKey] = obj;
                    delete placedObjects[oldKey];
                    delete placedSprites[oldKey];
                    updateTile(obj.layer, obj.x, obj.y); // Clear old tile
                    obj.x = targetX;
                    obj.y = targetY;
                    updateTile(obj.layer, obj.x, obj.y); // Update new tile
                    console.log(`Moved object to (${targetX}, ${targetY})${force ? ' with force' : ''}`);
                    break;
                }
                case "movePlayer": {
                    // Support #movePlay n, #movePlayer right, #movePlayer south force, etc.
                    const moveParams = resolveMoveParams(obj, command.args);
                    if (!moveParams) {
                        console.warn(`Invalid direction "${command.args.join(' ')}" provided for #movePlayer`);
                        break;
                    }
                    movePlayerByDirection(moveParams.direction, moveParams.step);
                    break;
                }
                case "teleport": {
                    // Send player to another board <boardnumber> at an x, y location. Example: #teleport 3 5,10 or #teleport 3 5 10
                    const targetBoard = resolveNumericArg(command.args[0]);
                    if (isNaN(targetBoard)) {
                        console.warn(`#teleport: Invalid board number "${command.args[0]}"`);
                        break;
                    }
                    let targetX, targetY;
                    if (command.args[1] && command.args[1].includes(',')) {
                        [targetX, targetY] = command.args[1].split(',').map(s => resolveNumericArg(s.trim()));
                    } else if (command.args[1] && command.args[2]) {
                        targetX = resolveNumericArg(command.args[1]);
                        targetY = resolveNumericArg(command.args[2]);
                    } else {
                        console.warn(`#teleport: Missing coordinates for board ${targetBoard}`);
                        break;
                    }

                    if (
                        isNaN(targetX) || isNaN(targetY) ||
                        targetX < 0 || targetY < 0 || targetX >= tilesX || targetY >= tilesY
                    ) {
                        console.warn(`#teleport: Invalid coordinates (${targetX}, ${targetY}) for board ${targetBoard}`);
                        break;
                    }

                    // Perform the teleportation
                    if (targetBoard !== currentBoard) {
                        // Use switchBoard to centralize loading, rendering, and sanitization.
                        // Provide an edgePlacement-like object so switchBoard places the player at the requested coords.
                        switchBoard(targetBoard, null, { targetBoard: targetBoard, targetLayer: player.layer || 2, targetX: targetX, targetY: targetY });
                    } else {
                        // If teleporting within the same board, just move the player
                        movePlayer(player.layer, targetX, targetY);
                        recordBoardEntryPosition(currentBoard);
                    }
                    break;
                }
                // Object visibility and appearance commands
                case "hideplayer":
                case "hidePlayer": {
                    player.hidden = true;
                    updateTile(player.layer, player.x, player.y);
                    renderLayersToMainCanvas();
                    break;
                }
                case "showplayer":
                case "showPlayer": {
                    player.hidden = false;
                    updateTile(player.layer, player.x, player.y);
                    renderLayersToMainCanvas();
                    break;
                }
                case "change": {
                    const spriteNumber = resolveNumericArg(command.args[0]);
                    if (isNaN(spriteNumber)) {
                        console.warn(`#change: Missing or invalid sprite number: ${command.args[0]}`);
                        break;
                    }

                    if (!command.args[1] || !command.args[2]) {
                        console.warn(`#change: Expected a sprite number and two hex colors. Usage: #change <sprite> <dark hex> <light hex>.`);
                        break;
                    }

                    const dark = parseHexColor(command.args[1]);
                    const light = parseHexColor(command.args[2]);
                    if (!dark || !light) {
                        console.warn(`#change: Colors must be valid #RGB or #RRGGBB hex values.`);
                        break;
                    }

                    // Apply sprite change
                    obj.sprite = spriteNumber;
                    obj.color = [dark, light];

                    const spriteKey = `${obj.layer},${obj.x},${obj.y}`;
                    if (placedSprites[spriteKey]) {
                        placedSprites[spriteKey].sprite = spriteNumber;
                        placedSprites[spriteKey].color = [dark, light];
                    }
                    updateTile(obj.layer, obj.x, obj.y); // Update tile with new sprite
                    renderLayersToMainCanvas(); // Ensure visual update
                    break;
                }
                case "changecolor":
                case "changeColor":
                case "color": {
                    if (!command.args[0]) {
                        console.warn(`#${command.name}: Expected one or two hex colors. Usage: #color <hex> [hex].`);
                        break;
                    }

                    const dark = parseHexColor(command.args[0]);
                    const light = command.args[1] ? parseHexColor(command.args[1]) : dark;
                    if (!dark || !light) {
                        console.warn(`#${command.name}: Colors must be valid #RGB or #RRGGBB hex values.`);
                        break;
                    }

                    let spriteKey = `${obj.layer},${obj.x},${obj.y}`;
                    if (placedSprites[spriteKey]) {
                        placedSprites[spriteKey].color = [dark, light];
                    }
                    if (placedObjects[spriteKey]) {
                        placedObjects[spriteKey].color = [dark, light];
                    }
                    updateTile(obj.layer, obj.x, obj.y);
                    renderLayersToMainCanvas();
                    break;
                }
                case "changesprite":
                case "changeSprite":
                case "sprite": {
                    const spriteNum = resolveNumericArg(command.args[0]);
                    if (isNaN(spriteNum)) {
                        console.warn("#changesprite: No sprite provided or NaN");
                        break;
                    }
                    let spriteKey = `${obj.layer},${obj.x},${obj.y}`;
                    if (placedSprites[spriteKey]) {
                        placedSprites[spriteKey].sprite = spriteNum;
                    }
                    if (placedObjects[spriteKey]) {
                        placedObjects[spriteKey].sprite = spriteNum;
                    }
                    updateTile(obj.layer, obj.x, obj.y);
                    renderLayersToMainCanvas();
                    break;
                }
                case 'become': {
                    const newType = command.args[0];
                    if (!newType) {
                        console.warn("#become: No type provided");
                        break;
                    }
                    if (!validTypes.has(newType)) {
                        console.warn(`#become: Invalid type "${newType}"`);
                        break;
                    }
                    let spriteKey = `${obj.layer},${obj.x},${obj.y}`;
                    if (placedSprites[spriteKey]) {
                        placedSprites[spriteKey].type = newType;
                    }
                    if (placedObjects[spriteKey]) {
                        placedObjects[spriteKey].type = newType;
                    }
                    updateTile(obj.layer, obj.x, obj.y);
                    renderLayersToMainCanvas();
                    break;
                }
                // Player and object stat commands
                case "give": {
                    let item = command.args[0];
                    let amount = resolveNumericArg(command.args[1]);
                    if (isNaN(amount)) amount = 1; // Default to 1 if not specified
                    adjustStat(player, item, amount);
                    console.log(`Gave ${amount} ${item}(s)`);
                    break;
                }
                case "take": {
                    let item = command.args[0];
                    let amountArg = command.args[1];
                    let amount;

                    // Support "all" and "half"
                    if (typeof amountArg === "string" && amountArg.toLowerCase() === "all") {
                        amount = player.stats[item] || 0;
                        console.log(`Taking all of ${item}, which is ${amount}, player ${player.stats[item]}`); // Debugging
                    } else if (typeof amountArg === "string" && amountArg.toLowerCase() === "half") {
                        amount = Math.floor((player.stats[item] || 0) / 2);
                    } else {
                        amount = resolveNumericArg(amountArg);
                        if (isNaN(amount)) amount = 1; // Default to 1 if not specified
                    }

                    if (amount <= 0) amount = 1; // Ensure at least 1 is taken

                    // Optional label as last argument
                    let label = null;
                    if (command.args.length > 2) {
                        label = command.args[command.args.length - 1];
                        if (!isNaN(label)) label = null;
                    }

                    // Check if player has enough of the stat
                    if (player.stats[item] === undefined || (player.stats[item] < amount && item !== 'health')) {
                        if (label && obj.labels && obj.labels[`:${label}`] !== undefined) {
                            obj.scriptIndex = obj.labels[`:${label}`] - 1;
                            return;
                        }
                        console.warn(`Not enough ${item} to take. No label provided.`);
                        return;
                    }

                    adjustStat(player, item, -amount);
                    if (player.stats.health <= 0) youDied();
                    console.log(`Took ${amount} ${item}(s)`);
                    break;
                }
                case "lock":
                    obj.locked = true;
                    break;
                case "unlock":
                    obj.locked = false;
                    break;
                case "playerlock":
                case "playerLock":
                case "lockplayer":
                case "lockPlayer":
                    player.locked = true;
                    break;
                case "playerunlock":
                case "playerUnlock":
                case "unlockplayer":
                case "unlockPlayer":
                    player.locked = false;
                    // Also change the board setting to reflect that the player is unlocked
                    if (boardData[currentBoard]) {
                        boardData[currentBoard].playerLocked = false;
                    }
                    break;
                case "playercanshoot":
                case "playerCanShoot":
                    player.canShoot = true;
                    boardData[currentBoard].playerCanShoot = true;
                    break;
                case "playercannotshoot":
                case "playerCannotShoot":
                    player.canShoot = false;
                    boardData[currentBoard].playerCanShoot = false;
                    break;
                case "let": {
                    // Usage: #let $var = value
                    let varName = command.args[0];
                    if (!varName || !varName.startsWith('$')) {
                        console.warn("#let: Global variable names must start with $");
                        break;
                    }
                    // Find '=' and join everything after as the value
                    let eqIndex = command.args.indexOf('=');
                    let value = eqIndex !== -1
                        ? command.args.slice(eqIndex + 1).join(" ").replace(/^"|"$/g, '')
                        : command.args.slice(1).join(" ").replace(/^"|"$/g, '');
                    scriptGlobals[varName] = resolveLetValue(value);
                    //console.log(`Global variables:`, scriptGlobals);
                    break;
                }
                case "set": { // #set flagName
                    if (!command.args[0]) {
                        console.warn("#set: No flag provided.");
                        break;
                    }
                    const flagRaw = command.args[0];
                    // Only allow letters, numbers, and underscores — no dots, parens, etc.
                    if (!/^[a-z0-9_]+$/i.test(flagRaw)) {
                        console.warn(`#set: "${flagRaw}" contains invalid characters. Flag names may only use letters, numbers, and underscores.`);
                        break;
                    }
                    const flag = flagRaw.toLowerCase();
                    if (RESERVED_FLAG_WORDS.has(flag)) {
                        console.warn(`#set: "${flag}" is a reserved word and cannot be used as a flag name.`);
                        break;
                    }
                    scriptFlags[flag] = true;
                    break;
                }
                case "clear": {
                    if (!command.args[0]) {
                        console.warn("#clear: No flag provided.");
                        break;
                    }
                    const flag = command.args[0].toLowerCase();
                    delete scriptFlags[flag];
                    break;
                }
                // Dialog and message commands
                // -------------------------
                // Per-object #message / #msg
                // Usage examples:
                //   #message x 20
                //   #msg duration 3000
                //   #message color #fff bgcolor #000
                //   #message style "width:80%;background:#222;color:#fff;"
                //   #message preset alert
                // -------------------------
                case "message":
                case "msg": {
                    // ensure object style exists
                    if (!obj.statusMessageStyle) obj.statusMessageStyle = { ...defaultStatusMessageStyle };

                    if (!command.args || command.args.length === 0) {
                        console.warn("#message: expected arguments (preset, x, y, duration, color, bgColor, font, style).");
                        break;
                    }

                    const first = String(command.args[0]).toLowerCase();

                    // RESET handling: #message reset
                    if (first === "reset") {
                        obj.statusMessageStyle = { ...defaultStatusMessageStyle };
                        break;
                    }

                    // preset handling: #message preset <name>
                    if (first === "preset") {
                        const presetName = command.args[1];
                        if (!presetName) {
                            console.warn("#message preset: missing preset name.");
                            break;
                        }
                        const preset = messageStylePresets[presetName];
                        if (!preset) {
                            console.warn(`#message preset: unknown preset "${presetName}".`);
                            break;
                        }
                        // apply preset onto a fresh style object
                        obj.statusMessageStyle = { ...defaultStatusMessageStyle, ...preset };
                        // keep any cssString already present on the preset (if created elsewhere)
                        if (preset.cssString) obj.statusMessageStyle.cssString = preset.cssString;
                        break;
                    }

                    // Generic key/value parsing. 'style' consumes the rest of the args as a CSS string.
                    for (let i = 0; i < command.args.length; i++) {
                        const key = String(command.args[i]).toLowerCase();

                        if (key === "style") {
                            // join remaining args as a single CSS string, strip surrounding quotes
                            const css = command.args.slice(i + 1).join(" ").replace(/^"|"$/g, "").trim();
                            obj.statusMessageStyle.cssString = css;
                            break; // style is last / consumes rest
                        }

                        const value = command.args[i + 1];
                        if (value === undefined) break;

                        if (key === "x") {
                            const n = resolveNumericArg(value);
                            obj.statusMessageStyle.x = isNaN(n) ? null : n;
                            i++;
                            continue;
                        }
                        if (key === "y") {
                            const n = resolveNumericArg(value);
                            obj.statusMessageStyle.y = isNaN(n) ? null : n;
                            i++;
                            continue;
                        }
                        if (key === "duration") {
                            const n = resolveNumericArg(value);
                            if (!isNaN(n)) obj.statusMessageStyle.duration = n;
                            i++;
                            continue;
                        }
                        if (key === "color") {
                            obj.statusMessageStyle.color = String(value).replace(/^"|"$/g, "");
                            i++;
                            continue;
                        }
                        if (key === "bgcolor" || key === "bgColor" || key === "background") {
                            obj.statusMessageStyle.bgColor = String(value).replace(/^"|"$/g, "");
                            i++;
                            continue;
                        }
                        if (key === "font") {
                            obj.statusMessageStyle.font = String(value).replace(/^"|"$/g, "");
                            i++;
                            continue;
                        }

                        // Unknown key — skip one to avoid infinite loop
                        console.warn(`#message: unknown key "${key}"`);
                        i++;
                    }

                    break;
                }
                // End status message handling
                // Dialog style handling
                case "dialog": {
                    if (!command.args.length) {
                        console.warn("#dialog: expected 'style \"...\"', 'mergestyle \"...\"', or 'default'.");
                        break;
                    }
                    const keyword = command.args[0].toLowerCase();
                    if (keyword === "style") {
                        const css = command.args.slice(1).join(" ").replace(/^"|"$/g, "").trim();
                        if (!css) {
                            console.warn("#dialog style: empty CSS string.");
                            break;
                        }
                        currentDialogStyle = css;
                        applyDialogStyle();
                        break;
                    }
                    if (keyword === "mergestyle") {
                        const css = command.args.slice(1).join(" ").replace(/^"|"$/g, "").trim();
                        if (!css) {
                            console.warn("#dialog mergestyle: empty CSS string.");
                            break;
                        }
                        currentDialogStyle = mergeCssStrings(defaultDialogStyle, css);
                        applyDialogStyle();
                        break;
                    }
                    if (keyword === "default") {
                        currentDialogStyle = defaultDialogStyle;
                        applyDialogStyle();
                        break;
                    }
                    console.warn(`#dialog: unknown argument "${keyword}".`);
                    break;
                }
                // Action commands
                case "shoot": {
                    if (!command.args[0]) {
                        console.warn('#shoot: No direction provided');
                        break;
                    }

                    let direction = command.args[0];
                    let opp = false;

                    // Handle 'opp' modifier
                    if (direction === 'opp') {
                        opp = true;
                        direction = command.args[1];
                    }

                    // Handle 'flow'
                    if (direction === 'flow') {
                        direction = obj.direction || 'right'; // Default to right if undefined
                        if (opp) {
                            switch (direction) {
                                case 'up': direction = 'down'; break;
                                case 'down': direction = 'up'; break;
                                case 'left': direction = 'right'; break;
                                case 'right': direction = 'left'; break;
                            }
                        }
                    } else if (direction === 'seek') {
                        direction = calculateSeekDirection(obj, player);
                        if (opp) {
                            switch (direction) {
                                case 'up': direction = 'down'; break;
                                case 'down': direction = 'up'; break;
                                case 'left': direction = 'right'; break;
                                case 'right': direction = 'left'; break;
                            }
                        }
                    } else {
                        direction = convertDirections(direction);
                        if (opp && direction !== -1) {
                            switch (direction) {
                                case 'up': direction = 'down'; break;
                                case 'down': direction = 'up'; break;
                                case 'left': direction = 'right'; break;
                                case 'right': direction = 'left'; break;
                            }
                        }
                    }

                    if (direction === -1) {
                        console.warn(`#shoot: Invalid direction "${command.args.join(' ')}"`);
                        break;
                    }

                    let { x, y } = calculateBulletPosition(obj.x, obj.y, direction);
                    let bullet = createBullet(canvas, x, y, direction, 16, 'white', obj.name);
                    bullet.origin = `${obj.layer},${obj.x},${obj.y}`;
                    bulletArray.push(bullet);
                    console.log(`Creating bullet at (${x}, ${y}) with direction ${direction}`);
                    break;
                }
                case 'hurt':
                case 'playerhurt':
                case 'playerHurt':
                    handlePlayerHurt();
                    break;
                case 'playerflash':
                case 'playerFlash':
                    flashPlayer();
                    break;
                case 'die':
                case "itemdie":
                    delete placedObjects[`${obj.layer},${obj.x},${obj.y}`];
                    delete placedSprites[`${obj.layer},${obj.x},${obj.y}`];
                    updateTile(obj.layer, obj.x, obj.y);
                    break;
                // Label and script control commands
                case "zapall":
                    // Zap all labels in the object
                    for (let label in obj.labels) {
                        if (label.startsWith(":")) {
                            obj.zappedLabels[label] = (obj.zappedLabels[label] || 0) + 1;
                        }
                    }
                    obj.labels = {}; // Clear all labels
                    break;
                case "zap": {
                    const zapLabel = command.args[0].startsWith(":") ? command.args[0] : ":" + command.args[0];
                    if (!obj.zappedLabels[zapLabel]) {
                        obj.zappedLabels[zapLabel] = 1;
                    } else {
                        obj.zappedLabels[zapLabel]++;
                    }
                    break;
                }
                case "use": {
                    const mixinName = command.args[0];
                    if (scriptMixins[mixinName]) {
                        // Insert mixin commands into the current script at the current index
                        obj.script.splice(obj.scriptIndex + 1, 0, ...scriptMixins[mixinName]);
                    } else {
                        console.warn(`#use: Mixin "${mixinName}" not found.`);
                    }
                    break;
                }
                case "restore": {
                    const restoreLabel = command.args[0].startsWith(":") ? command.args[0] : ":" + command.args[0];
                    delete obj.zappedLabels[restoreLabel];
                    break;
                }
                case "send": {
                    if (command.args.length === 1) {
                        // Jump to a label within the same object
                        let label = command.args[0];
                        if (!label.startsWith(":")) label = ":" + label;
                        const index = resolveLabel(obj, label);
                        if (index !== null) {
                            obj.scriptIndex = index - 1;
                        } else {
                            console.error(`Error: Label ${label} not found in script.`);
                        }
                    } else if (command.args.length === 2 && command.args[0].startsWith("@")) {
                        const targetName = command.args[0].slice(1);
                        let label = command.args[1];
                        if (!label.startsWith(":")) label = ":" + label;
                        const targetObjects = getCurrentScriptObjects().filter(
                            o => o.name === targetName || o.scriptTargetName === targetName
                        );
                        if (targetObjects.length === 0) {
                            console.error(`Error: Object with name "${targetName}" not found.`);
                            break;
                        }
                        for (const targetObject of targetObjects) {
                            if (targetObject.locked) {
                                console.warn(`Object "${targetName}" is locked and cannot receive #send.`);
                                continue;
                            }
                            const index = resolveLabel(targetObject, label);
                            if (index !== null) {
                                targetObject.scriptIndex = index;
                                targetObject.resting = false;
                            } else {
                                console.error(`Error: Label ${label} not found in object "${targetName}".`);
                            }
                        }
                    } else {
                        console.error(`Error: Invalid #send command arguments: ${command.args.join(" ")}`);
                    }
                    break;
                }
                case "maybe": {
                    if (Math.random() >= 0.5) break; // 50% chance to skip

                    if (!command.args.length) {
                        console.warn("#maybe: expected a command or label to execute.");
                        break;
                    }

                    const first = command.args[0];

                    // Label target (e.g., #maybe :attack)
                    if (first.startsWith(":")) {
                        const index = resolveLabel(obj, first);
                        if (index !== null) {
                            obj.scriptIndex = index - 1;
                        } else {
                            console.warn(`#maybe: Label ${first} not found.`);
                        }
                        break;
                    }

                    // Command target (e.g., #maybe hidelayer 3)
                    const maybeCommand = {
                        type: "command",
                        name: first.toLowerCase(),
                        args: command.args.slice(1),
                        blocking: false
                    };
                    executeObjectCommand(obj, maybeCommand);
                    break;
                }
                case "bind": {
                    if (!command.args[0] || !command.args[0].startsWith("@")) {
                        console.warn("#bind: No valid source object name provided.");
                        break;
                    }
                    const sourceName = command.args[0].slice(1);
                    const sourceObj = getCurrentScriptObjects().find(
                        o => o.name === sourceName || o.scriptTargetName === sourceName
                    );
                    if (!sourceObj) {
                        console.warn(`#bind: Source object "${sourceName}" not found.`);
                        break;
                    }
                    // Deep copy script and labels
                    obj.script = JSON.parse(JSON.stringify(sourceObj.script));
                    obj.labels = JSON.parse(JSON.stringify(sourceObj.labels));
                    obj.scriptIndex = 0;
                    obj.zappedLabels = {}; // Reset zapped labels
                    obj.name = sourceObj.name;
                    console.log(`#bind: Bound script from "${sourceName}" to "${obj.name || obj.id}"`);
                    break;
                }
                // Layer visibility and board appearance commands
                case "hideLayer":
                case "hidelayer": {
                    let layerToHide = resolveNumericArg(command.args[0]);
                    if (isNaN(layerToHide) || layerToHide < 1 || layerToHide > 3) {
                        console.warn(`#hidelayer: Invalid layer number: ${command.args[0]}`);
                        break;
                    }
                    if (hiddenLayers.has(layerToHide)) {
                        console.warn(`#hidelayer: Layer ${layerToHide} is already hidden.`);
                        break;
                    }
                    hiddenLayers.add(layerToHide);
                    renderLayersToMainCanvas();
                    break;
                }
                case "showLayer":
                case "showlayer": {
                    let layerToShow = resolveNumericArg(command.args[0]);
                    if (isNaN(layerToShow) || layerToShow < 1 || layerToShow > 3) {
                        console.warn(`#showlayer: Invalid layer number: ${command.args[0]}`);
                        break;
                    }
                    hiddenLayers.delete(layerToShow);
                    renderLayersToMainCanvas();
                    break;
                }

                case "nightmode":
                case "nightMode":
                    nightMode = !nightMode;
                    //set current board setting to nightmode
                    boardData[currentBoard].settings.nightMode = nightMode;
                    break;
                // Audio commands
                case "play":
                case "music": {
                    // args[0] is already unquoted thanks to tokenizeCommand in the parser
                    const trackName = command.args[0];
                    if (!trackName) {
                        console.warn('#music: No track name provided.');
                        break;
                    }
                    const loopFlag = command.args.includes('loop');
                    // parse optional fade-in: '#music track fade 500'
                    let fadeMs = 0;
                    const fidx = command.args.findIndex(a => a === 'fade' || a === 'fadein');
                    if (fidx !== -1 && command.args[fidx + 1]) {
                        const n = parseInt(command.args[fidx + 1], 10);
                        if (!isNaN(n) && n >= 0) fadeMs = n;
                    }
                    // parse optional fade-out applied to the outgoing track
                    let fadeOutMs = 0;
                    const oidx = command.args.findIndex(a => a === 'fadeout');
                    if (oidx !== -1 && command.args[oidx + 1]) {
                        const n = parseInt(command.args[oidx + 1], 10);
                        if (!isNaN(n) && n >= 0) fadeOutMs = n;
                    }
                    // parse optional track volume: '#music track volume 80'
                    let vol = 100;
                    const vidx = command.args.findIndex(a => a === 'volume' || a === 'vol');
                    if (vidx !== -1 && command.args[vidx + 1]) {
                        const n = parseInt(command.args[vidx + 1], 10);
                        if (!isNaN(n) && n >= 0 && n <= 100) vol = n;
                    }
                    playAudio(trackName, {
                        loop: loopFlag,
                        fadeIn: fadeMs,
                        fadeOut: fadeOutMs,
                        volume: vol / 100,
                    });
                    break;
                }
                case 'sfx':
                case 'sound': {
                    // args[0] is already unquoted thanks to tokenizeCommand in the parser
                    const sfxName = command.args[0];
                    if (!sfxName) {
                        console.warn('#sfx: No sound name provided.');
                        break;
                    }
                    // parse optional volume: '#sfx name volume 80'
                    let vol = 100;
                    const vidx = command.args.findIndex(a => a === 'volume' || a === 'vol');
                    if (vidx !== -1 && command.args[vidx + 1]) {
                        const n = parseInt(command.args[vidx + 1], 10);
                        if (!isNaN(n) && n >= 0 && n <= 100) vol = n;
                    }
                    // parse optional fade-in
                    let sfade = 0;
                    const sfidx = command.args.findIndex(a => a === 'fade' || a === 'fadein');
                    if (sfidx !== -1 && command.args[sfidx + 1]) {
                        const n = parseInt(command.args[sfidx + 1], 10);
                        if (!isNaN(n) && n >= 0) sfade = n;
                    }
                    // Play sfx over any music; do not stop current music
                    playAudio(sfxName, { loop: false, stopCurrent: false, fadeIn: sfade, volume: vol / 100 });
                    break;
                }
                case "pause": {
                    // Howler supports real pause/resume, so #pause suspends the
                    // music where it is and #resume picks it back up.
                    pauseAudio();
                    break;
                }
                case "resume":
                case "unpause": {
                    resumeAudio();
                    break;
                }
                case "musicpause": {
                    togglePauseAudio();
                    break;
                }
                case "stop": {
                    // support: #stop [fade <ms>]
                    let fadeMs = 0;
                    const idx = command.args.findIndex(a => a === 'fade' || a === 'fadeout');
                    if (idx !== -1 && command.args[idx + 1]) {
                        const n = parseInt(command.args[idx + 1], 10);
                        if (!isNaN(n) && n >= 0) fadeMs = n;
                    }
                    stopAudio(null, { fadeOut: fadeMs });
                    break;
                }
                case "mute":
                case "unmute": {
                    setMuted(command.name === "mute");
                    break;
                }
                case "volume": {
                    // args arrive as strings, so compare numerically.
                    const n = parseFloat(command.args[0]);
                    if (!Number.isFinite(n) || n < 0 || n > 100) {
                        console.warn('#volume: Expected a number between 0 and 100');
                        break;
                    }
                    setMasterVolume(n);
                    break;
                }
                case "audiostatus": {
                    console.log('AUDIO: unlocked =', isAudioUnlocked(),
                        '| master volume =', Math.round(getMasterVolume() * 100) + '%',
                        '| music =', getCurrentMusicKey() ?? 'none',
                        '| playing =', isMusicPlaying());
                    break;
                }
                // Debugging commands
                case "debug":
                    console.log("DEBUG: Object script:", obj.script);
                    console.log("DEBUG: Object labels:", obj.labels);
                    // Also print global script flags and globals for easier debugging
                    console.log("DEBUG: scriptFlags:", scriptFlags);
                    console.log("DEBUG: scriptGlobals:", scriptGlobals);
                    break;
                // Add more command handlers here...
                default: {
                    // Try to treat unknown command as a label jump
                    let labelKey = command.name;
                    if (labelKey.startsWith("#")) labelKey = labelKey.slice(1);
                    if (!labelKey.startsWith(":")) labelKey = ":" + labelKey;
                    if (obj.labels && obj.labels[labelKey] !== undefined) {
                        obj.scriptIndex = obj.labels[labelKey] - 1;
                        return;
                    }
                    console.warn(`Unknown command or label: #${command.name}`);
                    break;
                }
            }
            break;
        case "text":
            gamePaused = true; // Pause the game loop
            showDialog(command.text, obj);
            break;
        // Add more types as needed
        default:
            console.warn(`Unknown script type: ${command.type}`);
    }
}

function getOppositeDirection(dir) {
    switch (dir) {
        case 'up': return 'down';
        case 'down': return 'up';
        case 'left': return 'right';
        case 'right': return 'left';
        default: return dir;
    }
}

function resolveMoveParams(obj, args = []) {
    if (!args.length) return null;

    let index = 0;
    let token = args[index];
    let opp = false;

    if (token === 'opp') {
        opp = true;
        index++;
        token = args[index];
        if (!token) return null;
    }

    let direction;
    if (token === 'rndany' || token === 'random' || token === 'rndAny') {
        const dirs = ['up', 'down', 'left', 'right'];
        direction = dirs[Math.floor(Math.random() * dirs.length)];
    } else if (token === 'seek') {
        direction = calculateSeekDirection(obj, player);
        if (!direction) return null;
    } else {
        direction = convertDirections(token);
        if (direction === -1) return null;
    }
    if (opp) direction = getOppositeDirection(direction);

    const step = obj.fullStep ? 1 : 0.5;
    obj.fullStep = false;

    return { direction, step, argsUsed: index + 1 };
}

function moveObject(obj, direction, layer, step = 0.5) {
    const offsets = { up: [0, -step], down: [0, step], left: [-step, 0], right: [step, 0] };
    const dir = convertDirections(direction);

    if (!offsets[dir]) {
        console.warn(`Invalid direction: ${direction} for move`);
        return false;
    }

    const [dx, dy] = offsets[dir];
    const [newX, newY] = [obj.x + dx, obj.y + dy];

    const oldKey = `${layer},${obj.x},${obj.y}`;
    const newKey = `${layer},${newX},${newY}`;
    obj.direction = dir;

    if (canMoveTo(newX, newY, obj)) {
        placedSprites[newKey] = placedSprites[oldKey];
        placedObjects[newKey] = obj;

        delete placedObjects[oldKey];
        delete placedSprites[oldKey];

        updateTile(layer, obj.x, obj.y);

        obj.x = newX;
        obj.y = newY;

        updateTile(layer, obj.x, obj.y);
        return true;
    } else {
        handleObjectInteraction(oldKey, ":thud");
        return false;
    }
}

function handleObjectInteraction(tileKey, labelType) {
    let obj = placedObjects[tileKey];
    if (obj && obj.locked) return; // Prevent interaction if locked
    if (obj && obj.labels[labelType]) {
        let index = resolveLabel(obj, labelType);
        if (index !== null) {
            obj.scriptIndex = index - 1; // For player or other types, use index directly
            obj.waitTime = 0; // Reset wait time
            obj.waiting = false; // Reset waiting state
        } else {
            console.warn(`No active ${labelType} labels found.`);
        }
        obj.resting = false; // Wake up the object
    }
}

function handlePlayerInteraction(tileKey, labelType) {
    let obj = placedObjects[tileKey];
    if (obj && obj.locked) return; // Prevent interaction if locked
    if (obj && obj.labels[labelType]) {
        let labelKey = labelType.startsWith(":") ? labelType : ":" + labelType;
        let index = resolveLabel(obj, labelKey);
        if (index !== null) {
            if (obj.type === 'object') {
                obj.scriptIndex = index; // For objects, so next tick runs the label's first command
                obj.waitTime = 0;
                obj.waiting = false;
                obj.resting = false;
            }
            // Set the flag to prevent repeated triggers
            player.justInteracted = true;
        } else {
            console.warn(`No active ${labelType} labels found.`);
        }
    }
}

function handlePlayerObjectTouch(tileKey) {
    const obj = placedObjects[tileKey];
    if (!obj || obj.locked) return;

    // Keep :step precedence when an object defines both immediate labels.
    const immediateLabel = [':itemtouch', ':item', ':collect'].find(label => obj.labels?.[label]);
    if (immediateLabel) {
        runImmediateLabel(obj, immediateLabel);
        return;
    }

    if (!player.justInteracted) handlePlayerInteraction(tileKey, ':touch');
}

function runBoardEnterLabels() {
    for (const obj of getCurrentScriptObjects()) {
        const labelIndex = resolveLabel(obj, ':enter');
        const command = labelIndex === null ? null : obj.script[labelIndex];
        if (!command) continue;

        obj.scriptIndex = labelIndex;
        obj.waitTime = 0;
        obj.waiting = false;
        obj.resting = false;
        obj.timeSinceLastMove = 0;

        executeObjectCommand(obj, command);
        obj.scriptIndex++;
    }
}

function handlePlayerSignTouch(tileKey) {
    const sign = placedSprites[tileKey];
    if (!sign || sign.type !== 'sign') return;

    gamePaused = true;
    showDialog((sign.data?.script || '').replace(/(?:\r\n|\r|\n)/g, '<br>'));
}

function runImmediateLabel(obj, labelType) {
    let labelKey = labelType.startsWith(":") ? labelType : ":" + labelType;
    let index = resolveLabel(obj, labelKey);
    if (index === null) return;

    obj.scriptIndex = index;
    obj.waitTime = 0;
    obj.waiting = false;
    obj.resting = false;
    obj.moveInterval = 0; // Fastest possible speed (process immediately)
    let commandsExecuted = 0;
    while (obj.scriptIndex < obj.script.length) {
        if (commandsExecuted >= MAX_SCRIPT_COMMANDS_PER_UPDATE) {
            warnScriptCommandLimit(obj);
            break;
        }
        commandsExecuted++;

        const command = obj.script[obj.scriptIndex];
        executeObjectCommand(obj, command);
        obj.scriptIndex++;

        if (placedObjects[`${obj.layer},${obj.x},${obj.y}`] !== obj || command.blocking || obj.waiting) break;
    }
}

canvas.addEventListener('click', function (event) {
    // If a dialog is currently visible, ignore board clicks until it closes
    const dialog = document.getElementById('dialog-box');
    if (dialog && dialog.style.display !== 'none') return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;
    const { tileX, tileY } = getTileAtCanvasPosition(mouseX, mouseY);

    // Try all layers, top to bottom
    let obj = null;
    for (let layer = 3; layer >= 1; layer--) {
        obj = getObjectAtTile(tileX, tileY, layer);
        if (obj && obj.labels && obj.labels[':click']) {
            runImmediateLabel(obj, ':click');
            break;
        }
    }
});

function substituteGlobals(value) {
    if (typeof value === 'string') {
        return value.replace(/\$[a-zA-Z_][a-zA-Z0-9_]*/g, (placeholder) => {
            if (!Object.prototype.hasOwnProperty.call(scriptGlobals, placeholder)) return placeholder;
            const stored = scriptGlobals[placeholder];
            if (typeof stored === 'string') {
                const resolvedNumber = resolveNumericArg(stored);
                return isNaN(resolvedNumber) ? stored : String(resolvedNumber);
            }
            return String(stored);
        });
    }

    if (Array.isArray(value)) {
        return value.map(arg =>
            arg.startsWith('$') && scriptGlobals[arg] !== undefined
                ? scriptGlobals[arg]
                : arg
        );
    }

    return value;
}

function jumpToLabel(obj, label) {
    // label should include the colon, e.g., ':click'
    if (!obj.labels || !obj.labels[label]) {
        console.warn(`Label ${label} not found in object script.`);
        return;
    }
    const index = resolveLabel(obj, label);
    if (index !== null) {
        obj.scriptIndex = index;
        obj.waitTime = 0;
        obj.waiting = false;
        obj.resting = false;
    }
}

// Audio playback lives in js/audio.js (Howler-backed).
// Script commands #play / #music / #sfx / #pause / #stop / #volume call into
// that module, which owns the audio store, Howl cache and blob: URL lifetime.

// ##############################################
// ############ Dialog box functions ############
// ##############################################

// Paginated text that appears in the dialog box (or bubble)

function showScrollBox(lines, object = null) {
    const scrollBox = document.getElementById('scroll-box');
    const titleElement = document.getElementById('scroll-box-title');
    const content = document.getElementById('scroll-box-content');
    const linesElement = document.getElementById('scroll-box-lines');
    const statusElement = document.getElementById('scroll-box-status');
    const panel = scrollBox?.querySelector('.scroll-box-panel');
    if (!scrollBox || !titleElement || !content || !linesElement || !statusElement || !panel) {
        console.warn('Scroll box elements are missing.');
        gamePaused = false;
        requestAnimationFrame(animateGame);
        return;
    }

    if (!Array.isArray(lines)) {
        console.error('Scrollbox script is missing its line entries.', object);
        gamePaused = false;
        requestAnimationFrame(animateGame);
        return;
    }

    let scrollLines = [];
    let rowElements = [];
    let spacerElement = null;
    let currentIndex = 0;
    let closing = false;
    let closeTimer = null;
    const navigationKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    const blockedNavigationKeys = new Set(navigationKeys.filter(key => keys[key]));

    function setCurrent(index) {
        currentIndex = Math.max(0, Math.min(rowElements.length - 1, index));
        rowElements.forEach((row, rowIndex) => {
            row.classList.toggle('current', rowIndex === currentIndex);
            row.setAttribute('aria-selected', String(rowIndex === currentIndex));
        });
        statusElement.textContent = '';

        const currentRow = rowElements[currentIndex];
        if (currentRow) {
            const contentRect = content.getBoundingClientRect();
            const rowRect = currentRow.getBoundingClientRect();
            const rowTop = content.scrollTop + rowRect.top - contentRect.top - content.clientTop;
            const contentPaddingTop = parseFloat(getComputedStyle(content).paddingTop) || 0;
            const spacerHeight = spacerElement?.getBoundingClientRect().height || 0;
            content.scrollTop = Math.max(
                0,
                Math.min(rowTop - contentPaddingTop - spacerHeight, content.scrollHeight - content.clientHeight)
            );
        }
    }

    function renderScrollBox(nextLines) {
        scrollLines = nextLines.length ? nextLines : [{ type: 'text', text: '' }];
        currentIndex = 0;
        titleElement.textContent = object?.name || 'Scrollbox';
        statusElement.textContent = '';
        linesElement.replaceChildren();

        spacerElement = document.createElement('li');
        spacerElement.className = 'scroll-box-spacer';
        spacerElement.setAttribute('role', 'presentation');
        spacerElement.setAttribute('aria-hidden', 'true');
        linesElement.appendChild(spacerElement);

        rowElements = scrollLines.map((entry, index) => {
            const row = document.createElement('li');
            row.className = 'scroll-box-line';
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', 'false');
            row.textContent = entry.text || '\u00a0';

            if (entry.type === 'link') {
                row.classList.add('link');
                row.setAttribute('aria-label', `Link: ${entry.text}. Press Space or Enter to follow.`);
            }

            // Mouse navigation
            row.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                setCurrent(index);
                if (entry.type === 'link') followCurrentLink();
                content.focus();
            });
            linesElement.appendChild(row);
            return row;
        });

        linesElement.style.paddingBottom = `${content.clientHeight}px`;
        setCurrent(0);
    }

    function finishClose() {
        scrollBox.hidden = true;
        gamePaused = false;
        panel.removeEventListener('transitionend', handlePanelTransitionEnd);
        content.removeEventListener('keydown', handleKeydown);
        document.removeEventListener('keyup', handleKeyup);
        scrollBox.removeEventListener('click', handleOverlayClick);
        if (closeTimer !== null) clearTimeout(closeTimer);
        document.getElementById('lowToleranceCanvas')?.focus({ preventScroll: true });
        requestAnimationFrame(animateGame);
    }

    function handlePanelTransitionEnd(event) {
        if (event.target === panel && event.propertyName === 'clip-path') finishClose();
    }

    function cleanupScrollBox() {
        if (closing) return;
        closing = true;
        scrollBox.classList.remove('is-open');
        panel.addEventListener('transitionend', handlePanelTransitionEnd);

        const durations = getComputedStyle(panel).transitionDuration.split(',').map(duration => {
            const value = duration.trim();
            return value.endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000;
        });
        const duration = Math.max(...durations);
        if (duration <= 0) {
            finishClose();
        } else {
            closeTimer = setTimeout(finishClose, duration + 50);
        }
    }

    // Handle keyboard navigation and selection
    function handleKeydown(event) {
        if (event.key === 'F9' || event.key.toLowerCase() === 'l') { // Allow F9 or 'L' to close the scrollbox and allow loading
            cleanupScrollBox();
            if (event.key.toLowerCase() === 'l') gamePaused = false;
            return;
        }

        if (closing) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        if (blockedNavigationKeys.size > 0 && navigationKeys.includes(event.key)) {
            blockedNavigationKeys.add(event.key);
            event.preventDefault();
            event.stopPropagation();
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (event.key === 'ArrowUp') {
            setCurrent(currentIndex - 1);
        } else if (event.key === 'ArrowDown') {
            setCurrent(currentIndex + 1);
        } else if (event.key === 'Enter' || event.key === ' ') {
            followCurrentLink();
        } else if (event.key === 'Escape') {
            cleanupScrollBox();
        }
    }

    function handleKeyup(event) {
        blockedNavigationKeys.delete(event.key);
    }

    function followCurrentLink() {
        const entry = scrollLines[currentIndex];
        if (!entry || entry.type !== 'link') return;

        if (!entry.target) {
            cleanupScrollBox();
            return;
        }

        if (!object) {
            statusElement.textContent = `Cannot find label "${entry.target}" without a script object.`;
            return;
        }

        const label = entry.target.startsWith(':') ? entry.target : `:${entry.target}`;
        const labelIndex = resolveLabel(object, label);
        if (labelIndex === null) {
            statusElement.textContent = `No script label found for "${entry.target}".`;
            return;
        }

        const destinationCommand = object.script[labelIndex];
        if (destinationCommand?.type === 'scroll' && Array.isArray(destinationCommand.lines)) {
            object.scriptIndex = labelIndex + 1;
            object.waitTime = 0;
            object.waiting = false;
            object.resting = false;
            renderScrollBox(destinationCommand.lines);
            return;
        }

        cleanupScrollBox();
        object.scriptIndex = labelIndex;
        object.waitTime = 0;
        object.waiting = false;
        object.resting = false;
    }

    function handleOverlayClick(event) {
        if (event.target === scrollBox) {
            cleanupScrollBox();
        } else if (!content.contains(event.target)) {
            content.focus();
        }
    }

    scrollBox.hidden = false;
    scrollBox.classList.remove('is-open');
    renderScrollBox(lines);
    content.addEventListener('keydown', handleKeydown);
    document.addEventListener('keyup', handleKeyup);
    scrollBox.addEventListener('click', handleOverlayClick);
    content.focus({ preventScroll: true });
    scrollBox.getBoundingClientRect();
    scrollBox.classList.add('is-open');
}

function paginateText(text, maxLength) { // Split text into pages
    let pages = [];
    let segments = text.split("<page>"); // Split by <page> tag

    for (let segment of segments) {
        let words = segment.trim().split(" ");
        let currentPage = "";

        for (let word of words) {
            if ((currentPage + word).length <= maxLength) {
                currentPage += word + " ";
            } else {
                pages.push(currentPage.trim());
                currentPage = word + " ";
            }
        }
        if (currentPage.trim()) {
            pages.push(currentPage.trim());
        }
    }

    return pages;
}

function showDialog(text, object = null) {
    const resolvedText = substituteGlobals(text);
    let pages = paginateText(resolvedText, 200); // Adjust maxLength as needed
    let pageIndex = 0;
    const dialog = document.getElementById('dialog-box');

    dialog.style.cssText = currentDialogStyle; // apply global style

    // Set object name if available
    if (object && object.name) {
        dialog.setAttribute('data-object-name', object.name);
    } else {
        dialog.removeAttribute('data-object-name');
        dialog.style.borderRadius = 0;
    }

    function updateDialog() {
        dialog.innerHTML = pages[pageIndex];

        // Add '...' indicator if there's another page
        if (pageIndex < pages.length - 1) {
            dialog.setAttribute('data-next', 'true');
        } else {
            dialog.removeAttribute('data-next');
        }

        dialog.style.display = 'flex';
    }

    let inputBlocked = true;
    let dialogActive = true;
    updateDialog();

    setTimeout(() => inputBlocked = false, 300); // Block input for 300ms

    function cleanupDialog() {
        if (!dialogActive) return; // Prevent multiple cleanups
        dialogActive = false;
        dialog.style.display = 'none';
        gamePaused = false;
        document.removeEventListener('keydown', handleKeydown);
        document.removeEventListener('click', handleClick);
        requestAnimationFrame(animateGame);
    }

    function advanceDialog() {
        if (inputBlocked || !dialogActive) return;
        inputBlocked = true;
        pageIndex++;

        if (pageIndex < pages.length) {
            updateDialog();
            setTimeout(() => inputBlocked = false, 300);
        } else {
            cleanupDialog();
        }
    }

    function handleKeydown(event) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
            event.preventDefault();
            advanceDialog();
        }
    }

    function handleClick(event) {
        event.preventDefault();
        advanceDialog();
    }

    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('click', handleClick);
}

// Single status message 
function showStatusMessage(message, duration = defaultStatusMessageStyle.duration, style = {}) {
    // container: prefer element with id 'block' if present (editor/game layout), fall back to body
    const container = document.getElementById('block') || document.body;

    let el = document.getElementById('status-message');
    if (!el) {
        el = document.createElement('div');
        el.id = 'status-message';
        container.appendChild(el);
    }

    // 3. Trigger keyframe animation directly in JS
    el.animate([
        { opacity: 0, transform: 'translateX(-50%) translateY(10px)' }, // Start state
        { opacity: 1, transform: 'translateX(-50%) translateY(0)' }      // End state
    ], {
        duration: 300, // Duration in ms
        easing: 'ease-out',
        fill: 'forwards' // Retain end state
    });

    // Merge provided style with defaults
    const s = { ...defaultStatusMessageStyle, ...(style || {}) };

    // Build an inline css string (explicit and deterministic)
    const parts = [];

    // Positioning (centered horizontally by default)
    parts.push('position:absolute');
    parts.push('left:50%');
    parts.push('transform:translateX(-50%)');
    parts.push(`bottom:${(s.y !== null && s.y !== undefined) ? s.y + 'px' : '20px'}`);

    // Visual defaults
    parts.push('padding:8px 24px');
    parts.push('border-radius:6px');
    parts.push('pointer-events:none');
    parts.push('z-index:99');
    parts.push('display:block');
    parts.push('text-align:center');
    parts.push('max-width:80%');
    parts.push('box-sizing:border-box');

    // Colors / font if provided
    if (s.bgColor) parts.push(`background:${s.bgColor}`);
    if (s.color) parts.push(`color:${s.color}`);
    if (s.font) parts.push(`font:${s.font}`);

    // Append any raw cssString last so it can override defaults
    if (s.cssString) {
        const css = String(s.cssString).replace(/^"|"$/g, '').trim();
        if (css) parts.push(css.replace(/;$/, ''));
    }

    // Apply all styles at once
    el.style.cssText = parts.join(';') + ';';

    const resolved = substituteGlobals(message);

    // Set message text (use textContent to avoid HTML injection)
    el.textContent = resolved;

    clearTimeout(el._timeout);
    const hideAfter = (duration !== undefined && duration !== null) ? Number(duration) : s.duration;
    el._statusMessageActive = true;
    el._timeout = setTimeout(() => {
        el.style.display = 'none';
        el._statusMessageActive = false;
    }, isNaN(hideAfter) ? defaultStatusMessageStyle.duration : hideAfter);
}

function showCollisionStatusMessage(message) {
    const currentMessage = document.getElementById('status-message');
    if (currentMessage && currentMessage._statusMessageActive) return;
    showStatusMessage(message);
}

// Reset all objects' message styles to default
function resetAllMessageStyles() {
    for (const k in placedObjects) {
        if (placedObjects[k]) placedObjects[k].statusMessageStyle = { ...defaultStatusMessageStyle };
    }
}

// Pause Message
function showPauseMessage() {
    const dialog = document.getElementById('pause-box');
    if (!dialog) return;
    dialog.innerHTML = '<center><b style="font-size: 48px">Game Paused</b><br>Press P to Resume</center>';
    dialog.style.display = 'flex';
    // Restart animation for repeated pauses
    dialog.style.animation = 'none';
    void dialog.offsetWidth; // force reflow
    dialog.style.animation = '';
}

function hidePauseMessage() {
    const dialog = document.getElementById('pause-box');
    if (dialog) dialog.style.display = 'none';
}

// Game Over dialog

function showGameOver(text) {
    const dialog = document.getElementById('game-over-box');
    dialog.innerHTML = text;
    dialog.style.display = 'flex';
}

function youDied() {
    player.gameOver = true;
    gamePaused = true;
    showGameOver('<center>You Died<br><b style="font-size: 48px">Game Over</b></center>');
    cancelAnimationFrame(animateGame);
}

function flashPlayer() {
    player.flashRed = true;
    player.flashTimer = 200;
}

function handlePlayerHurt() {
    flashPlayer();
    if (boardData[currentBoard]?.reenterWhenHurt) reenterPlayer();
}

function applyPlayerDamage(amount) {
    player.stats.health -= amount;
    if (player.stats.health > 0) {
        handlePlayerHurt();
    } else {
        flashPlayer();
    }
    if (player.stats.health <= 0) youDied();
}

// #############################################
// ############ Collision detection ############
// #############################################

function getTileAtCanvasPosition(mouseX, mouseY) {
    // Assumes tileSizeX and tileSizeY are defined globally
    const tileX = Math.floor(mouseX / tileSizeX);
    const tileY = Math.floor(mouseY / tileSizeY);
    return { tileX, tileY };
}

function buildNavigationBlockedPositions(target, maxU, maxV, scale) {
    const blocked = new Set();
    const actorWidth = (player.width || tileSizeX) / tileSizeX;
    const actorHeight = (player.height || tileSizeY) / tileSizeY;
    const blockingTypes = new Set(['wall', 'object', 'break', 'sign', 'invisible', 'push']);

    for (const key in placedSprites) {
        const sprite = placedSprites[key];
        if (!sprite || sprite.type === 'player') continue;

        const [layer, spriteX, spriteY] = key.split(',').map(Number);
        if (layer !== player.layer) continue;
        if (!blockingTypes.has(sprite.type)) continue;

        const spriteWidth = (sprite.width || tileSizeX) / tileSizeX;
        const spriteHeight = (sprite.height || tileSizeY) / tileSizeY;
        const minU = Math.max(0, Math.floor((spriteX - actorWidth) * scale) + 1);
        const maxBlockedU = Math.min(maxU, Math.ceil((spriteX + spriteWidth) * scale) - 1);
        const minV = Math.max(0, Math.floor((spriteY - actorHeight) * scale) + 1);
        const maxBlockedV = Math.min(maxV, Math.ceil((spriteY + spriteHeight) * scale) - 1);

        for (let u = minU; u <= maxBlockedU; u++) {
            for (let v = minV; v <= maxBlockedV; v++) {
                blocked.add(`${u},${v}`);
            }
        }
    }

    for (const key in placedPassages) {
        const [layer, x, y] = key.split(',').map(Number);
        if (layer !== player.layer || (x === target.tileX && y === target.tileY)) continue;

        const u = Math.round(x * scale);
        const v = Math.round(y * scale);
        if (u >= 0 && v >= 0 && u <= maxU && v <= maxV) blocked.add(`${u},${v}`);
    }

    return blocked;
}

function getNavigationDistanceToSprite(u, v, spriteKey, sprite, step, scale, actorWidth, actorHeight) {
    const [, spriteX, spriteY] = spriteKey.split(',').map(Number);
    const actorLeft = u * step;
    const actorTop = v * step;
    const actorRight = actorLeft + actorWidth;
    const actorBottom = actorTop + actorHeight;
    const spriteRight = spriteX + (sprite.width || tileSizeX) / tileSizeX;
    const spriteBottom = spriteY + (sprite.height || tileSizeY) / tileSizeY;
    const gapX = Math.max(0, spriteX - actorRight, actorLeft - spriteRight);
    const gapY = Math.max(0, spriteY - actorBottom, actorTop - spriteBottom);
    const verticalOverlap = actorTop < spriteBottom && actorBottom > spriteY;
    const horizontalOverlap = actorLeft < spriteRight && actorRight > spriteX;

    if (gapX === 0 && gapY === 0 && !verticalOverlap && !horizontalOverlap) {
        return 1 / scale;
    }
    return gapX + gapY;
}

function pushNavigationNode(heap, node) {
    heap.push(node);
    let index = heap.length - 1;
    while (index > 0) {
        const parentIndex = Math.floor((index - 1) / 2);
        const parent = heap[parentIndex];
        if (parent.f < node.f || (parent.f === node.f && parent.h <= node.h)) break;
        heap[index] = parent;
        index = parentIndex;
    }
    heap[index] = node;
}

function popNavigationNode(heap) {
    const first = heap[0];
    const last = heap.pop();
    if (heap.length && last) {
        let index = 0;
        while (true) {
            const leftIndex = index * 2 + 1;
            const rightIndex = leftIndex + 1;
            if (leftIndex >= heap.length) break;
            let childIndex = leftIndex;
            if (
                rightIndex < heap.length &&
                (heap[rightIndex].f < heap[leftIndex].f ||
                    (heap[rightIndex].f === heap[leftIndex].f && heap[rightIndex].h < heap[leftIndex].h))
            ) {
                childIndex = rightIndex;
            }
            if (
                last.f < heap[childIndex].f ||
                (last.f === heap[childIndex].f && last.h <= heap[childIndex].h)
            ) {
                break;
            }
            heap[index] = heap[childIndex];
            index = childIndex;
        }
        heap[index] = last;
    }
    return first;
}

function findMouseNavigationPath(target) {
    const step = stepSize;
    const scale = 1 / step;
    const actorWidth = (player.width || tileSizeX) / tileSizeX;
    const actorHeight = (player.height || tileSizeY) / tileSizeY;
    const maxU = Math.floor((tilesX - actorWidth) * scale + 1e-8);
    const maxV = Math.floor((tilesY - actorHeight) * scale + 1e-8);
    const startU = Math.round(player.x * scale);
    const startV = Math.round(player.y * scale);
    const startKey = `${startU},${startV}`;

    if (startU < 0 || startV < 0 || startU > maxU || startV > maxV) {
        return { path: [], reachedTarget: false };
    }

    const blockedPositions = buildNavigationBlockedPositions(target, maxU, maxV, scale);
    const goals = [];
    const targetSprite = target.spriteKey ? placedSprites[target.spriteKey] : null;
    if (targetSprite) {
        let closestDistance = Infinity;
        for (let u = 0; u <= maxU; u++) {
            for (let v = 0; v <= maxV; v++) {
                if (blockedPositions.has(`${u},${v}`)) continue;
                const distance = getNavigationDistanceToSprite(
                    u, v, target.spriteKey, targetSprite, step, scale, actorWidth, actorHeight
                );
                if (distance < closestDistance) {
                    closestDistance = distance;
                    goals.length = 0;
                    goals.push([u, v]);
                } else if (distance === closestDistance) {
                    goals.push([u, v]);
                }
            }
        }
    } else {
        goals.push([Math.round(target.tileX * scale), Math.round(target.tileY * scale)]);
    }

    if (!goals.length) goals.push([Math.round(target.tileX * scale), Math.round(target.tileY * scale)]);
    const goalKeys = new Set(goals.map(([u, v]) => `${u},${v}`));
    const heuristic = (u, v) => {
        let distance = Infinity;
        for (const [goalU, goalV] of goals) {
            distance = Math.min(distance, Math.abs(u - goalU) + Math.abs(v - goalV));
        }
        return distance;
    };
    const open = [];
    const costs = new Map([[startKey, 0]]);
    const parents = new Map();
    const nodes = new Map([[startKey, [startU, startV]]]);
    const closed = new Set();
    const startH = heuristic(startU, startV);
    pushNavigationNode(open, { u: startU, v: startV, g: 0, h: startH, f: startH });

    let bestKey = startKey;
    let bestH = startH;
    let bestCost = 0;
    let foundGoal = false;

    while (open.length) {
        const current = popNavigationNode(open);
        const currentKey = `${current.u},${current.v}`;
        if (closed.has(currentKey) || costs.get(currentKey) !== current.g) continue;
        closed.add(currentKey);

        if (
            current.h < bestH ||
            (current.h === bestH && current.g < bestCost)
        ) {
            bestKey = currentKey;
            bestH = current.h;
            bestCost = current.g;
        }

        if (goalKeys.has(currentKey)) {
            bestKey = currentKey;
            foundGoal = true;
            break;
        }

        const neighbors = [
            [current.u - 1, current.v],
            [current.u + 1, current.v],
            [current.u, current.v - 1],
            [current.u, current.v + 1],
        ];
        for (const [u, v] of neighbors) {
            if (u < 0 || v < 0 || u > maxU || v > maxV) continue;
            const key = `${u},${v}`;
            if (closed.has(key)) continue;

            const g = current.g + 1;
            if (g >= (costs.get(key) ?? Infinity)) continue;
            const x = u * step;
            const y = v * step;
            if (blockedPositions.has(key)) continue;

            const h = heuristic(u, v);
            costs.set(key, g);
            parents.set(key, currentKey);
            nodes.set(key, [u, v]);
            pushNavigationNode(open, { u, v, g, h, f: g + h });
        }
    }

    const path = [];
    let key = bestKey;
    while (key !== startKey) {
        const position = nodes.get(key);
        if (!position) break;
        path.push({ x: position[0] * step, y: position[1] * step });
        key = parents.get(key);
        if (!key) return { path: [], reachedTarget: false };
    }
    path.reverse();
    return { path, reachedTarget: foundGoal };
}

function isPlayerTouchingSprite(spriteKey) {
    const sprite = placedSprites[spriteKey];
    if (!sprite) return false;
    const [, objectX, objectY] = spriteKey.split(',').map(Number);
    const actorLeft = player.x * tileSizeX;
    const actorTop = player.y * tileSizeY;
    const actorRight = actorLeft + (player.width || tileSizeX);
    const actorBottom = actorTop + (player.height || tileSizeY);
    const objectLeft = objectX * tileSizeX;
    const objectTop = objectY * tileSizeY;
    const objectRight = objectLeft + (sprite.width || tileSizeX);
    const objectBottom = objectTop + (sprite.height || tileSizeY);
    const verticalOverlap = actorTop < objectBottom && actorBottom > objectTop;
    const horizontalOverlap = actorLeft < objectRight && actorRight > objectLeft;
    const epsilon = 0.01;

    return (
        (verticalOverlap && (Math.abs(actorRight - objectLeft) < epsilon || Math.abs(actorLeft - objectRight) < epsilon)) ||
        (horizontalOverlap && (Math.abs(actorBottom - objectTop) < epsilon || Math.abs(actorTop - objectBottom) < epsilon))
    );
}

function finishMouseNavigationTarget(navigation) {
    const targetSprite = navigation.target.spriteKey
        ? placedSprites[navigation.target.spriteKey]
        : null;
    if (targetSprite && !navigation.interactionHandled &&
        isPlayerTouchingSprite(navigation.target.spriteKey)) {
        navigation.interactionHandled = true;
        if (targetSprite.type === 'object') {
            handlePlayerObjectTouch(navigation.target.spriteKey);
        } else if (targetSprite.type === 'sign') {
            handlePlayerSignTouch(navigation.target.spriteKey);
        }
    }
    if (navigation.finished || !navigation.held) mouseNavigation = null;
}

function updateMouseNavigation(deltaTime) {
    const navigation = mouseNavigation;
    if (!navigation) return;

    navigation.retryElapsed += deltaTime;
    if (
        navigation.needsPlan ||
        (navigation.held && navigation.retryElapsed >= mouseNavigationRetryInterval)
    ) {
        navigation.needsPlan = false;
        navigation.retryElapsed = 0;
        const result = findMouseNavigationPath(navigation.target);
        navigation.path = result.path;
        navigation.finished = result.reachedTarget;
        if (!navigation.path.length) {
            finishMouseNavigationTarget(navigation);
            return;
        }
    }

    if (!navigation.path.length) return;

    const next = navigation.path[0];
    const deltaX = next.x - player.x;
    const deltaY = next.y - player.y;
    if (Math.abs(deltaX) > 0) player.direction = deltaX < 0 ? 'left' : 'right';
    else if (Math.abs(deltaY) > 0) player.direction = deltaY < 0 ? 'up' : 'down';

    if (!canMoveTo(next.x, next.y)) {
        navigation.path = [];
        navigation.finished = false;
        navigation.retryElapsed = 0;
        if (!navigation.held) mouseNavigation = null;
        return;
    }
    if (mouseNavigation !== navigation) return;

    const oldKey = `${player.layer},${player.x},${player.y}`;
    const newKey = `${player.layer},${next.x},${next.y}`;
    player.x = next.x;
    player.y = next.y;
    player.transported = false;
    player.justInteracted = false;
    placedSprites[newKey] = placedSprites[oldKey];
    delete placedSprites[oldKey];
    navigation.path.shift();
    renderLayersToMainCanvas();

    if (!navigation.path.length) finishMouseNavigationTarget(navigation);
}

function getObjectAtTile(tileX, tileY, layer = 1) {
    // Default to layer 1 if not specified
    const key = `${layer},${tileX},${tileY}`;
    return placedObjects[key] || null;
}

function checkTiles(x, y, direction = 'down') {
    let leftTile = Math.floor(x / tileSizeX);
    let topTile = Math.floor(y / tileSizeY);
    let rightTile = Math.ceil((x + tileSizeX - 1) / tileSizeX) - 1;
    let bottomTile = Math.ceil((y + tileSizeY - 1) / tileSizeY) - 1;

    switch (direction) {
        case 'up':
            return [{ x: leftTile, y: topTile },
            { x: rightTile, y: topTile },];
        case 'down':
            return [{ x: leftTile, y: bottomTile },
            { x: rightTile, y: bottomTile },];
        case 'left':
            return [{ x: leftTile, y: topTile },
            { x: leftTile, y: bottomTile },];
        case 'right':
            return [{ x: rightTile, y: topTile },
            { x: rightTile, y: bottomTile },];
    }
}

function isOverlappingTile(object, tileX, tileY) {
    const tileLeft = tileX * tileSizeX;
    const tileTop = tileY * tileSizeY;
    const tileRight = tileLeft + tileSizeX;
    const tileBottom = tileTop + tileSizeY;

    const objLeft = object.x * tileSizeX;
    const objTop = object.y * tileSizeY;
    const objRight = objLeft + object.width;
    const objBottom = objTop + object.height;

    return !(objRight <= tileLeft ||
        objLeft >= tileRight ||
        objBottom <= tileTop ||
        objTop >= tileBottom);
}

function isBoundingBoxOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return (
        ax < bx + bw &&
        ax + aw > bx &&
        ay < by + bh &&
        ay + ah > by
    );
}

function isAlignedWithTile(object) {
    const epsilon = 0.01; // Small tolerance for floating-point precision
    const isAlignedX = Math.abs(object.x - Math.round(object.x)) < epsilon;
    const isAlignedY = Math.abs(object.y - Math.round(object.y)) < epsilon;
    return isAlignedX && isAlignedY;
}

function collectPlayerKey(sprite) {
    const collected = addKeyToStats(
        player.stats,
        sprite.data?.keyType,
        sprite.data?.value || 1
    );
    console.log(
        `Collected ${collected.keyType} key. ${collected.typeCount} ${collected.keyType} key(s); ` +
        `total keys: ${collected.total}`
    );
}

function canMoveTo(x, y, object = player) {
    // Hard bounds check: if out of current board, treat as blocked so edge logic can handle it
    if (object.type === 'player' || object.type === 'object' || object.type === 'bullet') {
        if (x < 0 || y < 0 || x >= tilesX || y >= tilesY) {
            return false;
        }
        // Also block if the bounding box would leave the board (prevents visual clipping at edges)
        const playerLeft = x * tileSizeX;
        const playerTop = y * tileSizeY;
        const playerWidth = object.width || tileSizeX;
        const playerHeight = object.height || tileSizeY;
        if (
            playerLeft < 0 ||
            playerTop < 0 ||
            playerLeft + playerWidth > tilesX * tileSizeX ||
            playerTop + playerHeight > tilesY * tileSizeY
        ) {
            return false;
        }
    }

    // Calculate the player's bounding box at the new position

    let playerLeft = x * tileSizeX;
    let playerTop = y * tileSizeY;
    let playerWidth = object.width || tileSizeX;
    let playerHeight = object.height || tileSizeY;
    if (object.type === 'bullet') {
        playerLeft = (x * tileSizeX) - object.width / 2;
        playerTop = (y * tileSizeY) - object.height / 2;
    }

    // --- Passage check: only for player, only at intended tile ---
    if (object.type === 'player') {
        const passageKey = `${object.layer},${Math.round(x)},${Math.round(y)}`;
        const isOnPassage = placedPassages[passageKey] && placedPassages[passageKey].type === 'passage';

        // Only trigger passage if:
        // 1. Player is aligned with the tile (centered)
        // 2. Player is NOT already fully overlapping the passage tile (prevents re-trigger)
        // 3. Player is moving ONTO the passage tile (not off)
        if (isOnPassage && isAlignedWithTile({ x, y })) {
            console.log('Player is on a passage tile:', passageKey);
            // Check if player was NOT already fully on this passage tile
            // (i.e., player.x/y before move is not the same as x/y after move)
            if (isOverlappingTile(object, Math.round(x), Math.round(y))) {
                object.locked = true; // Lock player movement
                let targetBoard = placedPassages[passageKey].data.board;
                let passageColor = placedPassages[passageKey].color;
                let colorKey = passageColor.join(',');
                console.log('Switching to board:', targetBoard, 'with colorKey:', colorKey);
                switchBoard(targetBoard, colorKey);
                return true; // Prevent movement (board switch will move player)
            }
            // If player is already fully on the passage tile, allow stepping off
            // (do NOT return false here, just continue to collision checks)
        }
    }

    // Check for collision with all placedSprites (except the player itself)
    for (const key in placedSprites) {
        const sprite = placedSprites[key];
        if (!sprite) {
            console.warn('placedSprites contains empty/undefined entry at key', key, 'currentBoard:', currentBoard);
            continue;
        }
        //if (sprite.type === 'player') continue; // Skip player sprite

        const [layer, objX, objY] = key.split(',').map(Number);

        // Only check collision if on the same layer
        if (layer !== object.layer) continue;

        if (object.id && sprite.id === object.id) continue; // Skip collision with itself


        // TESTING: Log sprite and object info for debugging
        let objLeft, objTop, objWidth, objHeight;
        try {
            objLeft = objX * tileSizeX;
            objTop = objY * tileSizeY;
            objWidth = sprite.width || tileSizeX; // Use sprite width or default tile size
            objHeight = sprite.height || tileSizeY;
        } catch (e) {
            console.error('Error calculating sprite dimensions for collision:', e);
            console.error('Sprite data:', sprite);
            console.log('Object data:', object);
            console.log('Key:', key);
            console.log('Current board:', currentBoard);
            console.log('World:', world[currentBoard]);
            continue;
        }
        // END TESTING


        if (isBoundingBoxOverlap(
            playerLeft, playerTop, playerWidth, playerHeight,
            objLeft, objTop, objWidth, objHeight
        )) {

            if (sprite.type === 'object' && object.type === 'bullet') {
                handlePlayerInteraction(key, ":shot");
                return false; // Bullet stops here
            }
            // --- Handle bullet hitting player ---
            if (sprite.type === 'player' && object.type === 'bullet' && object.origin !== 'player') {
                console.log('Bullet hit player!');
                applyPlayerDamage(object.damage || 1);
                return false; // Bullet stops here
            }

            // --- Handle player touching objects ---
            /*if (sprite.type === 'object' && object.type === 'player') {
                if (!player.justInteracted) {
                    handlePlayerInteraction(key, ":touch");
                }
                return false; // Block movement if you want the player to stop
            }*/

            if (sprite.type === 'object' && object.type === 'player') {
                if (!placedObjects[key]) return false;
                handlePlayerObjectTouch(key);
                if (!placedObjects[key]) return true;
                return false;
            }

            /*if (sprite.type === 'object' && object.type === 'player') {
                const obj = placedObjects[key];
                if (obj) {
                    // Run :step or :collect immediately if present
                    if (obj.labels && (obj.labels[':step'] || obj.labels[':collect'])) {
                        if (obj.labels[':step']) runImmediateLabel(obj, ':step');
                        else runImmediateLabel(obj, ':collect');
                    } else if (!player.justInteracted) {
                        handlePlayerInteraction(key, ":touch");
                    }
                }
                return false;
            }*/
            if (sprite.type === 'sign' && object.type === 'player') {
                handlePlayerSignTouch(key);
                return false; // Block movement while dialog is open
            }
            if (sprite.type === 'player' && object.type === 'object') {
                // Objects only push when explicitly requested (e.g., #push command)
                if (object._attemptPushOnce) {
                    object._attemptPushOnce = false; // consume flag
                    const pushed = tryPushPlayer(player.x, player.y, object.direction || 'right', layer);
                    if (pushed) return true;
                }

                const objectKey = `${object.layer},${object.x},${object.y}`;
                handleObjectInteraction(objectKey, ":bump"); // Trigger bump interaction for the object bumping into player
                return false;
            }
            if ((sprite.type === 'coin' || sprite.type === 'ammo' || sprite.type === 'key') && object.type === 'object') {
                // Do Not allow object to collect or destroy coins, ammo, or keys
                return false; // Block object from collecting
            }
            if (sprite.type === 'break' && object.type === 'bullet') {
                // Destroy the break tile
                delete placedSprites[key];
                updateTile(layer, objX, objY);
                return false; // Bullet stops here
            }
            if ((sprite.type === 'coin' || sprite.type === 'ammo' || sprite.type === 'key' || sprite.type === 'step') && object.type === 'player') {
                if (sprite.type === 'coin') {
                    player.stats.coin += sprite.data?.value || 1;
                    console.log(`Collected coin. Total coins: ${player.stats.coin}`);
                }
                if (sprite.type === 'ammo') {
                    player.stats.ammo += sprite.data?.value || 1;
                    console.log(`Collected ammo. Total ammo: ${player.stats.ammo}`);
                }
                if (sprite.type === 'key') {
                    collectPlayerKey(sprite);
                }
                delete placedSprites[key];
                updateTile(layer, objX, objY);
                renderLayersToMainCanvas();
                return true;
            }
            if (sprite.type === 'door' && object.type === 'player') {
                const keyType = normalizeKeyType(sprite.data?.keyType);
                if (consumeKeyFromStats(player.stats, keyType)) {
                    delete placedSprites[key];
                    updateTile(layer, objX, objY);
                    renderLayersToMainCanvas();
                    console.log(`Unlocked ${keyType} door.`);
                    return false;
                }

                const message = String(sprite.data?.message || '').trim()
                    || `The door is locked. It needs a ${keyType} key.`;
                showCollisionStatusMessage(message);
                return false;
            }
            if (
                sprite.type === 'push' &&
                (object.type === 'player' || object.type === 'object' || object.type === 'bullet')
            ) {
                const success = tryPushTiles(objX, objY, object.direction, layer);
                if (success) return true;
                return false;
            }
            if (sprite.type === 'invisible' && object.type === 'bullet') {
                // Allow bullet to pass through invisible tiles
                return true; // Allow bullet to pass
            }
            if (sprite.type === 'wall' || sprite.type === 'object' || sprite.type === 'break' || sprite.type === 'sign' || sprite.type === 'invisible' || sprite.type === 'door') {
                if (sprite.id && object.id && sprite.id === object.id) {
                    console.log('Skipping self-collision for object id:', object.id);
                    continue;
                } else {
                    //console.log('Blocking due to object collision:', { spriteId: sprite.id, objectId: object.id });
                    return false;
                }
                return false; // Block movement
            }
            // ...other logic...

        }
    }

    return true; // No collision, movement allowed
}

// Check if movement crosses the board edge and whether the linked board allows entry
function canMoveAcrossEdge(x, y, layer = player.layer) {
    const playerWidth = tileSizeX; // assume player is 1 tile; adjust if player.width differs
    const playerHeight = tileSizeY;
    const rightEdge = (x * tileSizeX) + playerWidth > tilesX * tileSizeX;
    const bottomEdge = (y * tileSizeY) + playerHeight > tilesY * tileSizeY;

    const dir = (() => {
        if (x < 0) return 'west';
        if (rightEdge) return 'east';
        if (y < 0) return 'north';
        if (bottomEdge) return 'south';
        return null;
    })();

    if (!dir) return { allowed: false }; // not an edge case

    const link = boardData[currentBoard]?.linkedBoards?.[dir];
    if (!link && link !== 0) return { allowed: false }; // no linked board

    const targetBoard = link;
    const targetLayer = layer;

    // Compute entry coords on target board
    let targetX = x;
    let targetY = y;
    switch (dir) {
        case 'north': targetY = tilesY - 1; break;
        case 'south': targetY = 0; break;
        case 'west': targetX = tilesX - 1; break;
        case 'east': targetX = 0; break;
    }

    const targetKey = `${targetLayer},${targetX},${targetY}`;
    const targetBoardData = world[targetBoard];
    if (!targetBoardData) return { allowed: false };

    // Check every tile the player's bounding box would cover on the target board (handles half-step offsets)
    const pw = player.width || tileSizeX;
    const ph = player.height || tileSizeY;
    const left = targetX * tileSizeX;
    const top = targetY * tileSizeY;
    const right = left + pw;
    const bottom = top + ph;

    const minTileX = Math.floor(left / tileSizeX);
    const maxTileX = Math.floor((right - 0.001) / tileSizeX);
    const minTileY = Math.floor(top / tileSizeY);
    const maxTileY = Math.floor((bottom - 0.001) / tileSizeY);

    for (let ty = minTileY; ty <= maxTileY; ty++) {
        for (let tx = minTileX; tx <= maxTileX; tx++) {
            // If the target board dimensions differ from the current board, still guard against out-of-range
            if (tx < 0 || ty < 0 || tx >= tilesX || ty >= tilesY) return { allowed: false };
            const key = `${targetLayer},${tx},${ty}`;
            const blocking = targetBoardData[key];
            if (blocking && (blocking.type === 'wall' || blocking.type === 'object' || blocking.type === 'break' || blocking.type === 'sign' || blocking.type === 'invisible')) {
                return { allowed: false };
            }
        }
    }

    return {
        allowed: true,
        targetBoard,
        targetX,
        targetY,
        targetLayer,
        dir
    };
}

function tryPushTiles(startX, startY, direction, layer) {
    let pushTiles = [];
    let x = startX;
    let y = startY;

    // Move in the specified direction and collect pushable tiles
    while (true) {
        let key = `${layer},${x},${y}`;
        let sprite = placedSprites[key];
        if (!sprite || sprite.type !== 'push') break;

        // Check pushType
        let pushType = (sprite.data && sprite.data.pushType) ? sprite.data.pushType : 'ANY';
        if (
            (pushType === 'EW' && !(direction === 'left' || direction === 'right')) ||
            (pushType === 'NS' && !(direction === 'up' || direction === 'down'))
        ) {
            // Block pushing in disallowed direction
            return false;
        }

        pushTiles.push({ x, y }); // Add to list of pushable tiles

        // Move to next tile in the same direction
        switch (direction) {
            case 'up': y -= 1; break;
            case 'down': y += 1; break;
            case 'left': x -= 1; break;
            case 'right': x += 1; break;
        }
    }

    // The last tile in pushTiles is the final pushable tile
    let lastTile = pushTiles[pushTiles.length - 1];
    let newX = lastTile.x;
    let newY = lastTile.y;

    // Check if there is space at the end to move everything
    switch (direction) {
        case 'up': newY -= 1; break;
        case 'down': newY += 1; break;
        case 'left': newX -= 1; break;
        case 'right': newX += 1; break;
    }

    // Prevent pushing into the player
    if (isOverlappingTile(player, newX, newY)) return false;

    // Prevent pushing off the board
    if (newX < 0 || newY < 0 || newX >= tilesX || newY >= tilesY) {
        return false;
    }

    // Prevent pushing into any object (moving or not)
    for (const objKey in placedObjects) {
        const obj = placedObjects[objKey];
        if (obj.type !== 'object') continue; // Only block for objects
        // Calculate object's bounding box
        const objLeft = obj.x * tileSizeX;
        const objTop = obj.y * tileSizeY;
        const objWidth = obj.width || tileSizeX;
        const objHeight = obj.height || tileSizeY;
        // Calculate push block's destination bounding box
        const pushLeft = newX * tileSizeX;
        const pushTop = newY * tileSizeY;
        const pushWidth = tileSizeX;
        const pushHeight = tileSizeY;
        if (isBoundingBoxOverlap(pushLeft, pushTop, pushWidth, pushHeight, objLeft, objTop, objWidth, objHeight)) {
            return false; // Blocked by object (even if not grid-aligned)
        }
    }
    let pushKey = `${layer},${newX},${newY}`;
    if (
        placedSprites[pushKey] ||
        (placedPassages && placedPassages[pushKey] && placedPassages[pushKey].type === 'passage')
    ) {
        return false; // Block pushing into passages or any occupied tile
    }

    // Move all pushable tiles forward
    for (let i = pushTiles.length - 1; i >= 0; i--) {
        let oldKey = `${layer},${pushTiles[i].x},${pushTiles[i].y}`;
        let newKey = `${layer},${pushTiles[i].x + (newX - lastTile.x)},${pushTiles[i].y + (newY - lastTile.y)}`;

        placedSprites[newKey] = placedSprites[oldKey]; // Move tile
        delete placedSprites[oldKey]; // Remove from old position

        updateTile(layer, pushTiles[i].x, pushTiles[i].y);
        updateTile(layer, pushTiles[i].x + (newX - lastTile.x), pushTiles[i].y + (newY - lastTile.y));

        //moveSpeed += i * 10; // move speed based on number of tiles pushed
    }

    return true; // Movement allowed
}

function tryPushPlayer(startX, startY, direction, layer) {
    let dx = 0, dy = 0;
    switch (direction) {
        case 'up': dy = -1; break;
        case 'down': dy = 1; break;
        case 'left': dx = -1; break;
        case 'right': dx = 1; break;
        default:
            return false;
    }

    const newX = player.x + dx;
    const newY = player.y + dy;

    // Prevent pushing out of bounds
    if (newX < 0 || newY < 0 || newX >= tilesX || newY >= tilesY) return false;

    // Examine the destination tiles for obstacles/items
    const tiles = checkTiles(newX * tileSizeX, newY * tileSizeY, direction);
    let shouldRender = false;

    for (let tile of tiles) {
        const tileKey = `${layer},${tile.x},${tile.y}`;
        const destSprite = placedSprites[tileKey];
        if (!destSprite) continue;

        if (destSprite.type === 'push') {
            const success = tryPushTiles(tile.x, tile.y, direction, layer);
            if (!success) return false; // Block if we cannot push the push-tile chain
            continue;
        }

        if (destSprite.type === 'coin' || destSprite.type === 'ammo' || destSprite.type === 'key') {
            if (destSprite.type === 'coin') player.stats.coin += destSprite.data?.value || 1;
            if (destSprite.type === 'ammo') player.stats.ammo += destSprite.data?.value || 1;
            if (destSprite.type === 'key') collectPlayerKey(destSprite);
            delete placedSprites[tileKey];
            updateTile(layer, tile.x, tile.y);
            shouldRender = true;
            continue;
        }

        if (destSprite.type === 'step') {
            delete placedSprites[tileKey];
            updateTile(layer, tile.x, tile.y);
            shouldRender = true;
            continue;
        }

        // Block on walls, objects, signs, breaks, invisible, etc.
        if (destSprite.type === 'wall' || destSprite.type === 'object' || destSprite.type === 'break' || destSprite.type === 'sign' || destSprite.type === 'invisible' || destSprite.type === 'door') {
            return false;
        }
    }

    // Push the player one tile
    const oldKey = `${player.layer},${player.x},${player.y}`;
    const newKey = `${player.layer},${newX},${newY}`;
    player.x = newX;
    player.y = newY;

    placedSprites[newKey] = placedSprites[oldKey];
    delete placedSprites[oldKey];

    for (const key in placedObjects) {
        if (placedObjects[key].pendingRemoval) {
            delete placedObjects[key];
            delete placedSprites[key];
            updateTile(...key.split(',').map(Number));
            shouldRender = true;
        }
    }

    if (shouldRender) renderLayersToMainCanvas();
    return true;
}

// #########################################
// ############ Player movement ############
// #########################################

function updatePlayer(deltaTime) {
    accumulatedTime += deltaTime;
    if (accumulatedTime < moveSpeed) return; // Wait for the next frame
    accumulatedTime = 0;

    // Normalize legacy `player.lock` to `player.locked` and respect lock state
    if (player.lock !== undefined) { player.locked = player.lock; delete player.lock; }
    if (player.locked) return;

    if (mouseNavigation) {
        updateMouseNavigation(deltaTime);
        return;
    }

    //let oldTiles = getOverlappingTiles(player.x * 32, player.y * 32);
    let newX = player.x;
    let newY = player.y;
    // old x and y?

    if (player.health === 0) youDied();

    // Determine desired deltas (vertical priority, then horizontal), but allow sliding fallback
    let dx = 0;
    let dy = 0;
    if (keys['ArrowUp']) dy = -stepSize;
    else if (keys['ArrowDown']) dy = stepSize;

    if (keys['ArrowLeft']) dx = -stepSize;
    else if (keys['ArrowRight']) dx = stepSize;

    const tryMove = (tx, ty) => {
        if (canMoveTo(tx, ty)) {
            player.transported = false;
            return { moved: true, x: tx, y: ty };
        }
        const edge = canMoveAcrossEdge(tx, ty, player.layer);
        if (edge.allowed) {
            switchBoard(edge.targetBoard, null, edge);
            return { moved: true, switched: true };
        }
        return { moved: false };
    };

    // Try vertical first (if any), then horizontal as a fallback to restore sliding along walls
    let moved = false;
    if (dy !== 0) {
        const res = tryMove(player.x, player.y + dy);
        if (res.switched) return; // board switch handled placement
        if (res.moved) {
            newY = player.y + dy;
            moved = true;
        }
    }

    if (!moved && dx !== 0) {
        const res = tryMove(player.x + dx, player.y);
        if (res.switched) return; // board switch handled placement
        if (res.moved) {
            newX = player.x + dx;
            moved = true;
        }
    }

    if (newX !== player.x || newY !== player.y) {
        if (!player.transported) {
            const oldKey = `${player.layer},${player.x},${player.y}`;
            const newKey = `${player.layer},${newX},${newY}`;

            player.x = newX;
            player.y = newY;

            placedSprites[newKey] = placedSprites[oldKey];
            delete placedSprites[oldKey];
        }
        player.transported = false;
        player.justInteracted = false; // Reset the flag after moving

        renderLayersToMainCanvas();
    }
}

// Move player by a direction and step (step in tiles: 1 or 0.5)
function movePlayerByDirection(direction, step = 1) {
    const dir = convertDirections(direction);
    if (dir === -1) {
        console.warn(`Invalid direction provided for movePlayer: ${direction}`);
        return false;
    }

    const offsets = { up: [0, -step], down: [0, step], left: [-step, 0], right: [step, 0] };
    if (!offsets[dir]) {
        console.warn(`movePlayerByDirection: unknown direction ${direction}`);
        return false;
    }

    const [dx, dy] = offsets[dir];
    const targetX = player.x + dx;
    const targetY = player.y + dy;

    // Set player direction for push logic
    player.direction = dir;

    // Handle board-edge transitions
    const edge = canMoveAcrossEdge(targetX, targetY, player.layer);
    if (edge.allowed) {
        switchBoard(edge.targetBoard, null, edge);
        return true;
    }

    // Try normal movement
    if (!canMoveTo(targetX, targetY, player)) {
        // Attempt to push if possible
        const pushed = tryPushPlayer(player.x, player.y, dir, player.layer);
        if (pushed) return true;
        return false;
    }

    // Perform the move
    const oldKey = `${player.layer},${player.x},${player.y}`;
    const newKey = `${player.layer},${targetX},${targetY}`;

    if (!player.transported) {
        player.x = targetX;
        player.y = targetY;
        placedSprites[newKey] = placedSprites[oldKey];
        delete placedSprites[oldKey];
    } else {
        player.x = targetX;
        player.y = targetY;
    }

    player.transported = false;
    player.justInteracted = false;
    renderLayersToMainCanvas();
    return true;
}

function movePlayer(newLayer, newX, newY, shouldRender = true) {
    // Remove player from old position (always from the current board data)
    player.locked = true; // lock player movement before attempting to move
    const oldBoardSprites = world[currentBoard] || placedSprites;
    const oldKey = `${player.layer},${player.x},${player.y}`;
    if (oldBoardSprites && oldBoardSprites[oldKey]) {
        delete oldBoardSprites[oldKey];
    }

    // Update player object
    player.layer = newLayer;
    player.x = newX;
    player.y = newY;
    player.transported = true;

    // Add player to new position
    const newKey = `${newLayer},${newX},${newY}`;
    placedSprites[newKey] = { ...player, type: 'player' };

    if (shouldRender) renderLayersToMainCanvas();
    player.locked = false; // Ensure player is unlocked after moving
}

function recordBoardEntryPosition(board) {
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) return;
    boardEntryPositions[board] = {
        layer: player.layer ?? 2,
        x: player.x,
        y: player.y,
    };
}

function reenterPlayer() {
    const entry = boardEntryPositions[currentBoard] || boardData[currentBoard]?.playerStart;
    if (!entry || !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) {
        console.warn(`Cannot re-enter: no entry position for board ${currentBoard}.`);
        return false;
    }

    movePlayer(entry.layer ?? player.layer ?? 2, entry.x, entry.y, false);
    player.locked = boardData[currentBoard]?.playerLocked ?? false;
    renderLayersToMainCanvas();
    return true;
}

// Remove invalid or undefined entries from placedSprites to avoid runtime errors
function sanitizePlacedSprites() {
    for (const key in placedSprites) {
        const val = placedSprites[key];
        if (!val || typeof val !== 'object') {
            delete placedSprites[key];
            continue;
        }
        // Ensure basic expected properties exist
        if (val.type === undefined) {
            delete placedSprites[key];
            continue;
        }
    }
}

// #############################################
// ######## Events & loading functions #########
// #############################################

// Load board and replace sprite sheet
function handleLoadedBoard(spriteSheetData, boardData) {
    deactivateAllBullets(bulletArray); // Deactivate all bullets
    unloadAllAudio(); // Drop the previous project's Howls and blob: URLs
    worldBoardObjects = {};
    boardScriptObject = null;
    placedSprites = boardData;
    replaceSpriteSheet(spriteSheetData);

    placedObjects = loadObjectsFromGameData(placedSprites);
    console.log('Loaded Board', placedSprites);

    sanitizePlacedSprites();

    loaded = true;
    player = findPlayerSprite();
    player = { ...playerStats, ...player };

    nightMode = false;
    // Hide dialog and game over boxes
    document.getElementById('dialog-box').style.display = 'none';
    document.getElementById('game-over-box').style.display = 'none';
    gamePaused = false;
    if (playerPaused) {
        hidePauseMessage();
        playerPaused = false;
    }
    player.locked = false;

    //stats = player.stats;
    console.log('Loaded Stats', playerStats);
    console.log(player);

    runBoardEnterLabels();
    drawBoard(); // Generate all layers
    renderLayersToMainCanvas(); // Draw them onto the main canvas
}

function handleLoadedGame(spriteSheetData, boardList, worldData, worldSettingsData = {}, boardSettingsData = {}) {
    deactivateAllBullets(bulletArray); // Deactivate all bullets  
    unloadAllAudio(); // Drop the previous project's Howls and blob: URLs

    boards = boardList; // Load the board list
    world = worldData; // Load the world data
    worldData = worldSettingsData || {};
    animationSettings = worldData.animations || { definitions: [], fps: 6, playbackMode: 'forward' };
    const savedBoardSettings = boardSettingsData || {};
    boardData = {}; // Reset board metadata
    boardEntryPositions = {};
    worldBoardObjects = {};

    replaceSpriteSheet(spriteSheetData); // Load the sprite sheet data

    // Helper to get board name from boards array
    function getBoardName(boardNum) {
        const entry = boards.find(b => b[0] === Number(boardNum));
        return entry ? entry[1] : `Board ${boardNum}`;
    }

    // Extract board scripts before tile objects so their mixins are available first.
    for (const board in world) {
        const saved = savedBoardSettings[board] || savedBoardSettings[String(board)] || savedBoardSettings[Number(board)];
        const boardScript = createBoardScriptObject(board, saved?.boardScript || "");
        if (boardScript) worldBoardObjects[board] = boardScript;
        loadPassagesFromGameData(world[board], board);
        worldObjects[board] = loadObjectsFromGameData(world[board]);

        // Fallback player start from tile data if not provided in settings
        const fallbackPlayerStart = (() => {
            for (const key in world[board]) {
                if (world[board][key].type === 'player') {
                    const [layer, x, y] = key.split(',').map(Number);
                    return { layer, x, y };
                }
            }
            return null;
        })();


        // Normalizing night mode setting for the board, allowing the legacy "nightmode" key as well ( ?? saved?.dark )
        const savedNightMode = saved?.nightMode ?? saved?.nightmode ?? false;

        boardData[board] = {
            ...(saved || {}),
            boardName: (saved && saved.boardName) || getBoardName(board),
            playerStart: (saved && saved.playerStart) || fallbackPlayerStart,
            playerLocked: (saved && saved.playerLocked) || false,
            light: world[board].light !== undefined ? world[board].light : (saved?.light ?? true),
            nightMode: world[board].nightMode !== undefined ? world[board].nightMode : savedNightMode
        };
    }

    // if there is any board data for layer opacity:
    console.log('layer opacity settings (board 2):', boardData[2]?.layer3Opacity);
    console.log('all board opacity settings:', Object.fromEntries(Object.entries(boardData).map(([k, v]) => [k, { layer1Opacity: v.layer1Opacity, layer2Opacity: v.layer2Opacity, layer3Opacity: v.layer3Opacity }])));
    console.log('Loaded world settings:', worldData);
    console.log('Loaded world objects:', worldObjects);
    console.log('Loaded board settings:', savedBoardSettings);

    currentBoard = 2;
    placedSprites = world[currentBoard];                // Get the current board from the world object
    placedObjects = worldObjects[currentBoard];         // Get objects for the current board
    boardScriptObject = worldBoardObjects[currentBoard] || null;
    placedPassages = worldPassages[currentBoard] || {}; // Load passages for the current board
    sanitizePlacedSprites();
    Object.keys(spriteCache).forEach(key => delete spriteCache[key]); // Safe clear sprite cache
    hiddenLayers.clear();                                             // Clear hidden layers

    loaded = true;                                           // Mark the game as loaded
    player = findPlayerSprite();                             // Find the player sprite on the current board
    playerStats = structuredClone(defaultPlayerStats);       // Reset player stats
    player = { ...playerStats, ...player };                  // Merge default stats with player sprite data
    nightMode = boardData[currentBoard]?.nightMode || false; // Set night mode based on current board settings
    gamePaused = false;        // Unpause the game
    if (playerPaused) {        // If the player was paused, hide the pause message
        hidePauseMessage();
        playerPaused = false;
    }
    player.locked = boardData[currentBoard]?.playerLocked ?? false;     // Apply the starting board's lock setting
    player.canShoot = boardData[currentBoard]?.playerCanAttack ?? false; // Apply the starting board's shooting ability
    player.gameOver = false;   // Reset game over state
    recordBoardEntryPosition(currentBoard);

    //scriptFlags.length = 0;          // Clear set flags
    Object.keys(scriptFlags).forEach(key => delete scriptFlags[key]);
    //scriptGlobals.length = 0;        // Clear global variables
    Object.keys(scriptGlobals).forEach(key => delete scriptGlobals[key]);
    //player.flags = {};       // Reset player flags
    //player.vars = {};        // Reset player variables

    // Hide dialog and game over boxes
    document.getElementById('dialog-box').style.display = 'none';    // Hide any open dialog box
    document.getElementById('game-over-box').style.display = 'none'; // Hide the game over box
    document.title = `LTZ - 'Untitled'`;                             // Placeholder title
    canvas.focus();                                                  // Ensure canvas is focused for input

    console.log('Loaded World');
    runBoardEnterLabels();
    drawBoard();                // Generate all layers for the current board
    renderLayersToMainCanvas(); // Draw them onto the main canvas
    requestAnimationFrame(animateGame);
}

function loadPassagesFromGameData(gameData, board) {
    //if (!worldPassages[board]) {
    worldPassages[board] = {}; // Initialize storage for the board if it doesn't exist
    //}

    for (const key in gameData) {
        const sprite = gameData[key];
        if (sprite.type === 'passage') {
            const [layer, x, y] = key.split(',').map(Number); // Extract layer, x, y from the key
            worldPassages[board][`${layer},${x},${y}`] = sprite; // Store passage data for the board
            console.log('Loaded passage:', { board, key, sprite });
        }
    }

    return worldPassages[board]; // Return the passages for the current board
}

async function switchBoard(board, colorKey = null, edgePlacement = null) {
    mouseNavigation = null;
    const wasPaused = gamePaused;
    gamePaused = true;

    await canvasFade({ duration: 100, direction: 'out', pauseDuringFade: false });

    deactivateAllBullets(bulletArray); // Deactivate all bullets

    placedSprites = world[board]; // Get the current board from the world object
    placedObjects = worldObjects[board]; // Use preloaded objects
    boardScriptObject = worldBoardObjects[board] || null;
    placedPassages = worldPassages[board] || {}; // Load passages for the current board
    sanitizePlacedSprites();

    let placed = false;

    // Edge-based placement overrides passage logic when provided
    if (edgePlacement && edgePlacement.targetBoard === board) {
        movePlayer(edgePlacement.targetLayer, edgePlacement.targetX, edgePlacement.targetY, false);
        placed = true;
    }

    if (!placed && colorKey) {
        // Lookup passage color in placedPassages for a match
        for (const key in placedPassages) {
            const passage = placedPassages[key];
            const passageColorKey = passage.color.join(','); // Create a unique key for the passage color

            if (passageColorKey === colorKey) { // Compare the color keys
                const [layer, x, y] = key.split(',').map(Number); // Extract layer, x, y from the key
                movePlayer(layer, x, y, false); // Use movePlayer to update the player's position
                placed = true;
                break; // Exit loop after finding the first match
            }
        }
    }

    // If no placement yet, use playerStart from boardData
    if (!placed) {
        const start = boardData[board]?.playerStart;
        if (start) {
            movePlayer(start.layer, start.x, start.y, false);
            placed = true;
        }
    }

    // Final fallback: find existing player sprite on the target board
    if (!placed) {
        let playerSprite = findPlayerSprite();
        if (playerSprite) {
            movePlayer(playerSprite.layer, playerSprite.x, playerSprite.y, false);
            placed = true;
        } else {
            console.warn('No player start position found for board', board);
        }
    }

    // Update game state based on the new board's settings
    nightMode = boardData[board]?.nightMode || false;
    currentBoard = board;
    player.locked = boardData[currentBoard]?.playerLocked ?? false;
    player.canShoot = boardData[currentBoard]?.playerCanAttack ?? true; // Apply the starting board's shooting ability

    recordBoardEntryPosition(board);
    runBoardEnterLabels();
    drawBoard();
    renderLayersToMainCanvas(); // Draw them onto the main canvas

    await canvasFade({ duration: 100, direction: 'in', pauseDuringFade: false });

    gamePaused = wasPaused;
    if (!gamePaused && !playerPaused) requestAnimationFrame(animateGame);
}

function saveGame() { // Save current world state to localStorage
    const saveData = {
        world,
        playerStats,
        boardData,
        worldSettings: worldData,
        boardSettings: Object.fromEntries(Object.entries(boardData).map(([k, v]) => [k, {
            playerStart: v.playerStart
        }]))
    };
    localStorage.setItem('saveData', JSON.stringify(saveData));
}

function findPlayerSprite() {
    for (const key in placedSprites) {
        const sprite = placedSprites[key];
        if (!sprite) continue;
        if (sprite.type === 'player') {
            const [layer, x, y] = key.split(',').map(Number); // Extract layer, x, y from the key
            return { layer, x, y, ...sprite }; // Return sprite with position data
        }
    }
    return null; // Return null if no player is found
}

// Key mapping (now using key names instead of key codes)
let util = { Tab: "tab", Enter: "enter", Shift: "shift", Alt: "alt", Escape: "esc", PageUp: "rePag", PageDown: "avPag", End: "end", Home: "home", ArrowLeft: "left", ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", F1: "F1", F2: "F2", F3: "F3", F4: "F4", F6: "F6", F7: "F7", F8: "F8", F9: "F9", F10: "F10", F12: "F12" };

document.addEventListener("keydown", (event) => {
    canvas.style.cursor = 'none'; // Hide the default cursor when using keyboard controls

    // Browsers keep the AudioContext suspended until a real user gesture, which
    // would silently drop any track a script starts on board load. Every
    // keydown is a valid gesture, so wake the context on the first one.
    if (!isAudioUnlocked()) unlockAudio();

    // Set key state, but clear movement keys immediately if player is locked
    keys[event.key] = true;
    if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
    ) {
        mouseNavigation = null;
    }

    // Loading and saving - F5 and F9 are the industry standard for saving and loading.
    if (event.key === 'F9') { // loading whole worlds
        console.log('Opening file system');
        loadLtz(handleLoadedGame);
    }

    const key = event.code;
    if (util[key]) {
        event.preventDefault();
    }

    if (event.key === 'm' && !event.repeat) { // Toggle mute audio
        const muted = toggleUserMute();
        showStatusMessage(muted ? "Audio muted 🔇" : "Audio unmuted 🔊");
    }

    if (player.locked) {
        // Prevent arrow movement while locked
        keys['ArrowUp'] = false;
        keys['ArrowDown'] = false;
        keys['ArrowLeft'] = false;
        keys['ArrowRight'] = false;
        return; // still allow other global keys (F3 etc.) handled above
    }

    //console.log(event.key, event.code); // Debugging

    if (event.key === 'f') { // show player location
        //console.log('Placed sprites:', placedSprites);
        console.log('Player location:', player.layer, player.x, player.y);
        console.log('Player direction:', player.direction);
        console.log('Player stats:', player.stats);
        console.log('Step size:', stepSize);
        console.log('Bullets active:', bulletArray.filter(b => b.active));
        console.log('Number of bullets active:', bulletArray.filter(b => b.active).length);
    }

    // Block all other keys if not loaded
    if (!loaded) return;

    if (!player.locked) { // Prevent input if player is locked
        // Shift-first aim/shoot: hold Shift, press arrow to shoot without moving
        if (event.key === 'Shift') {
            shiftAiming = true;
            event.preventDefault();

            // Stop movement when entering aim mode
            keys['ArrowUp'] = false;
            keys['ArrowDown'] = false;
            keys['ArrowLeft'] = false;
            keys['ArrowRight'] = false;
            return;
        }

        if (shiftAiming && (
            event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'ArrowLeft' ||
            event.key === 'ArrowRight')) {
            // Prevent movement while aiming
            event.preventDefault();
            keys[event.key] = false;

            if (player.canShoot && bulletArray.filter(b => b.active).length < player.maxBullets) {

                // Update direction based on the arrow pressed
                if (event.key === 'ArrowUp') player.direction = 'up';
                else if (event.key === 'ArrowDown') player.direction = 'down';
                else if (event.key === 'ArrowLeft') player.direction = 'left';
                else if (event.key === 'ArrowRight') player.direction = 'right';
                const w = getEquippedWeaponConfig();
                bulletArray.push(createBullet(
                    canvas,
                    player.x + 0.5,
                    player.y + 0.5,
                    player.direction,
                    w.speed,
                    w.color,
                    'player',
                    w.size,
                    w.damage
                ));
            }
            //return;
        }

        if (event.key === 'l' && !gamePaused) { // load game (possibly DEPRECATED  )
            loadCombinedData(handleLoadedBoard);
        }

        if (event.key === 'r') {
            drawBoard(); // Generate all layers
            renderLayersToMainCanvas(); // Draw them onto the main canvas
        }

        if (event.key === 'p') { // P to Pause/Resume
            if (!gamePaused) {   // The difference between gamePaused and playerPaused is that gamePaused is for dialogs and locking the game, playerPaused is for user pausing
                playerPaused = !playerPaused;
                if (!playerPaused) {
                    hidePauseMessage();
                    resumeAudio();
                    requestAnimationFrame(animateGame);
                } else {
                    pauseAudio();
                    showPauseMessage();
                }
                // Optionally show/hide your pause UI here
            }
        }

        if (event.key === 's' && !gamePaused) { // S to save
            saveGame();
        }

        if (event.key === ' ' && !gamePaused && player.canShoot && bulletArray.filter(b => b.active).length < player.maxBullets) { // Space bar to shoot
            const w = getEquippedWeaponConfig();
            bulletArray.push(createBullet(
                canvas,
                player.x + 0.5,
                player.y + 0.5,
                player.direction,
                w.speed,
                w.color,
                'player',
                w.size,
                w.damage
            ));
            //console.log('Shot fired. Active bullets:', bulletArray.filter(b => b.active).length);
        }

        if (event.key === 'n') { // M to toggle night mode (TEMPORARY)
            nightMode = !nightMode;
            boardData[currentBoard].nightMode = nightMode; // Update boardData for current board
            renderLayersToMainCanvas(); // Redraw layers to apply night mode
        }

        if (event.key === 'K') { // kill switch for testing. Stop animation frame and stop program
            cancelAnimationFrame(animateGame);
        }
        updateDirection(); // Update direction based on keys held
    }

});

document.addEventListener('keyup', (event) => {
    if (!loaded) return; // Ignore input if game not loaded
    keys[event.key] = false;

    if (event.key === 'Shift') {
        shiftAiming = false;
    }

    updateDirection(); // Update direction when key is released
    if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
    ) {
        player.justInteracted = false;
    }
});

// Function to determine the correct direction
function updateDirection() {
    if (keys['ArrowUp']) {
        player.direction = 'up';
    } else if (keys['ArrowDown']) {
        player.direction = 'down';
    } else if (keys['ArrowLeft']) {
        player.direction = 'left';
    } else if (keys['ArrowRight']) {
        player.direction = 'right';
    }
}

document.addEventListener('mousemove', (event) => {
    canvas.style.cursor = 'default'; // Show default cursor when mouse is moved (indicating interactivity)
});

// Clicking the canvas is also a user gesture — use it to unlock audio for
// players who never touch the keyboard.
canvas.addEventListener('mousedown', (event) => {
    if (!isAudioUnlocked()) unlockAudio();
    if (event.button !== 0 || !loaded || gamePaused || playerPaused || player.locked) return;

    const dialog = document.getElementById('dialog-box');
    if (dialog && dialog.style.display !== 'none') return;

    const rect = canvas.getBoundingClientRect();
    const canvasX = (event.clientX - rect.left) * canvas.width / rect.width;
    const canvasY = (event.clientY - rect.top) * canvas.height / rect.height;
    const { tileX, tileY } = getTileAtCanvasPosition(canvasX, canvasY);
    if (tileX < 0 || tileY < 0 || tileX >= tilesX || tileY >= tilesY) return;

    const key = `${player.layer},${tileX},${tileY}`;
    const clickedSprite = placedSprites[key];
    const blockingTypes = ['wall', 'object', 'break', 'sign', 'invisible', 'push', 'door'];
    const spriteKey = clickedSprite && blockingTypes.includes(clickedSprite.type) ? key : null;

    mouseNavigation = {
        target: { tileX, tileY, spriteKey },
        path: [],
        held: true,
        needsPlan: true,
        finished: false,
        retryElapsed: 0,
        interactionHandled: false,
    };
    keys['ArrowUp'] = false;
    keys['ArrowDown'] = false;
    keys['ArrowLeft'] = false;
    keys['ArrowRight'] = false;
});

window.addEventListener('mouseup', (event) => {
    if (event.button !== 0 || !mouseNavigation) return;
    mouseNavigation.held = false;
    if (!mouseNavigation.path.length && !mouseNavigation.needsPlan && !mouseNavigation.finished) {
        mouseNavigation = null;
    }
});

// Start the animation
//requestAnimationFrame(animateGame);
drawDefaultTitleScreen()