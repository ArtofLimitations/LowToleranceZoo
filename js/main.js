import { toolbar, updateType, updateLayers } from './toolbar.js';
import { drawSprite, createDataURL, convertToImageData, adjustColor } from './sprite.js';
import { closeSpriteEditor, editSprite, updateSpriteData } from './sprite-editor.js';
import { createAnimationEditor } from './animation-editor.js';
import { getDataFromSheet, getSpriteSheet, replaceSpriteSheet } from './sprite-sheet.js';
import { closePalette, getRecentColors, pickColor, currentColors, updateColor, toolbarSwapColor, PALETTE_RGBA } from './palette.js';
import { KEY_TYPES, normalizeKeyType } from './player-stats.js';
import { saveCombinedData, loadCombinedData, saveLtz, loadLtz, loadSpriteSheetDialog } from './file.js';
import { addAudioToStore, removeAudioFromStore, getAudioStore } from './ltz.js';
import { previewAudio } from './audio.js';
import { closeObjectEditor, editObject, getObjectData, scriptLanguage, scriptHighlightStyle } from './object-editor.js';
import { EditorView, basicSetup } from 'https://esm.sh/codemirror';

const boardScriptEditorTheme = EditorView.theme({
    '&': {
        height: '100%',
        backgroundColor: '#131313',
        color: '#ffc800'
    },
    '.cm-scroller': {
        overflow: 'auto',
        fontFamily: "'Courier New', Courier, monospace"
    },
    '.cm-content': {
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        caretColor: '#ffc800'
    },
    '.cm-gutters': {
        backgroundColor: '#1b1b1b',
        color: '#888',
        borderRight: '1px solid #333'
    },
    '&.cm-focused': {
        outline: '1px solid #111'
    },
    '.cm-activeLine': {
        backgroundColor: '#41414173'
    },
    '.cm-cursor, .cm-dropCursor': {
        borderLeft: '1px solid #ffc800'
    },
    '.cm-selectionBackground': {
        backgroundColor: '#2f3d64'
    }
});

document.addEventListener('DOMContentLoaded', () => {
    console.log('Low Tolerance Zoo');

    // Canvas Configurations
    var displayWidth = 1152;
    var displayHeight = 800;
    const canvas = document.getElementById('lowToleranceCanvas');
    var scale = 1;
    canvas.style.width = displayWidth + 'px';
    canvas.style.height = displayHeight + 'px';
    canvas.width = displayWidth * scale;
    canvas.height = displayHeight * scale;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const editorToolbar = document.getElementById('lowToleranceToolbar');
    const overlay = document.getElementById('overlay');

    // Low Tolerance Zoo editor Configurations
    const tileSizeX = 32;                // Single tile size
    const tileSizeY = 32;
    let hiddenLayers = new Set();        // Set to hold hidden layers
    let placedSprites = {};              // Store the positions of placed sprites (as key-value pairs)
    const boardHistories = {};
    const historyLimit = 200;
    let suppressHistory = false;
    let tilesX = 36;                     // Board width and height
    let tilesY = 25;
    let [cursorX, cursorY] = [9, 4];     // Keyboard cursor
    let currentSprite = 1;               // Sprite to draw. Default = 1
    let currentLayer = 2;                // Layer to draw sprite on. 1 = floor 2 = default 3 = ceiling
    let tileSetLength = 999;             // Size of tileset
    let colors = currentColors;          // colors selected from palette
    let type = 'wall';                   // type of sprite to place. wall, object, sign, passage, item, coin, ammo, invisible
    let currentAmount = 1;               // current value for item amount (ammo, coins, health, etc)
    let currentKeyType = KEY_TYPES[0];
    let currentDoorKeyType = KEY_TYPES[0];
    let animationDefinitions = [];
    let animationFps = 6;
    let animationPlaybackMode = 'forward';
    let tileData = { script: '' };       // extra data for tile (script, amount, etc)
    let popup = { active: false, type: null };
    let popupOutsideClickHandler = null;
    let popupKeydownHandler = null;
    let popupCloseCallback = null;
    let colorIntensity = 10;             // lighten/darken intensity (1-50)
    let intensityTooltip = { visible: false, timeout: null }; // tooltip for intensity changes
    let boardList = [[1, 'Title Screen'], [2, 'Default']];
    let currentBoard = 2;                // current board ID
    let world = {};                      // default type for placed sprites
    let worldSaveData = {
        spritesheet: [],      // Will be filled when saving
        boards: [],           // Board list
        world: {},            // Board data

        // World-level settings and scripts
        worldSettings: {
            filename: 'world',           // Default save filename (no extension)
            playerStyles: {
                sprite: 1,
                color: [[0, 0, 255, .5], [255, 255, 255, 1]]
            },
            startingStats: {
                health: 100,
                ammo: 10,
                coins: 0,
                // ...add more as needed
            },
            switchBoardOnDeath: false,   // Whether to switch boards on player death
            deathBoard: 1,               // Board ID to go to on death
            globalScripts: "",           // Any global script text
            animations: {
                definitions: [],
                fps: 6,
                playbackMode: 'forward'
            },
            // ...future global settings
        },

        // Per-board settings and scripts (dynamically populated)
        boardSettings: {}
    };

    // Helper function to create default board settings
    function createDefaultBoardSettings(boardId, options = {}) {
        return {
            playerStart: options.playerStart || { x: 10, y: 5, layer: 2 },
            reenterWhenHurt: options.reenterWhenHurt !== undefined ? options.reenterWhenHurt : false,
            linkedBoards: options.linkedBoards || { east: null, west: null, north: null, south: null },
            dark: options.dark || false,
            nightMode: options.nightMode !== undefined ? options.nightMode : options.nightmode || false,
            layer1Opacity: options.layer1Opacity !== undefined ? options.layer1Opacity : 1.0,
            layer2Opacity: options.layer2Opacity !== undefined ? options.layer2Opacity : 1.0,
            layer3Opacity: options.layer3Opacity !== undefined ? options.layer3Opacity : 1.0,
            bulletLimit: options.bulletLimit !== undefined ? options.bulletLimit : 256,
            playerLocked: options.playerLocked || false,
            playerCanAttack: options.playerCanAttack !== undefined ? options.playerCanAttack : true,
            canReset: options.canReset !== undefined ? options.canReset : false,
            canSave: options.canSave !== undefined ? options.canSave : true,
            boardName: options.boardName || `Board ${boardId}`,
            boardScript: options.boardScript || "",
            // ...future board settings can be added here
        };
    }

    // Normalize board settings to ensure consistent property names, especially for night mode
    function normalizeBoardSettings(settings) {
        if (!settings || typeof settings !== 'object') return settings;
        if (settings.nightmode !== undefined && settings.nightMode === undefined) {
            settings.nightMode = settings.nightmode;
            delete settings.nightmode;
        }
        return settings;
    }

    // Initialize board settings for a specific board
    function initializeBoardSettings(boardId, options = {}) {
        const defaults = createDefaultBoardSettings(boardId, options);
        let existing = normalizeBoardSettings(worldSaveData.boardSettings[boardId]);

        if (!existing) {
            worldSaveData.boardSettings[boardId] = JSON.parse(JSON.stringify(defaults));
            console.log('initializeBoardSettings: created defaults for board', boardId);
            return worldSaveData.boardSettings[boardId];
        }

        // Detect accidental shared references between boards and fix them.
        for (const otherId in worldSaveData.boardSettings) {
            if (Number(otherId) === Number(boardId)) continue;
            if (worldSaveData.boardSettings[otherId] === existing) {
                console.warn('initializeBoardSettings: duplicated settings reference detected for board', boardId, 'and board', otherId);
                existing = JSON.parse(JSON.stringify(existing));
                worldSaveData.boardSettings[boardId] = existing;
                break;
            }
        }

        // If no options provided, return existing settings directly to avoid
        // re-merging and re-cloning on hot paths (draw loops, getters, etc.).
        if (!options || Object.keys(options).length === 0) {
            return existing;
        }

        // Merge options into a cloned settings object when explicit options are given
        worldSaveData.boardSettings[boardId] = JSON.parse(JSON.stringify({
            ...defaults,
            ...existing,
            ...options
        }));

        if (options.boardName) {
            worldSaveData.boardSettings[boardId].boardName = options.boardName;
        }

        console.log('initializeBoardSettings: merged settings for board', boardId);
        return worldSaveData.boardSettings[boardId];
    }

    function getCurrentBoardSettings() {
        return initializeBoardSettings(currentBoard);
    }

    function getLayerOpacity(layer) {
        const settings = getCurrentBoardSettings();
        const key = `layer${layer}Opacity`;
        const value = settings?.[key];
        if (typeof value !== 'number') return 1;
        return Math.max(0, Math.min(1, value));
    }

    let key = { ctrl: false, shift: false, alt: false, lastClick: 0, clickDelay: 100 };   // keyboard status object. click delay in ms
    let mouse = {
        x: cursorX, y: cursorY, oldX: cursorX, oldY: cursorY, down: false,
        button: 0, mode: 'draw', lastClick: 0, clickDelay: 50
    };                                                                                    // mouse status object. click delay. see handleMouseMove function. click delay in ms
    let player = { x: 20, y: 20, oldX: 20, oldY: 20, layer: 2, oldLayer: 2 };             // basic stats for player
    let statusMessageTimeout = null; // timer for temporary canvas messages

    // ######################################
    //          LOW TOLERANCE ZOO
    // ######################################

    function createPlayer() {
        placedSprites[`${player.layer},${player.x},${player.y}`] = {
            sprite: 1,
            image: getSpriteImage(),
            color: [[0, 0, 255, .5], [255, 255, 255, 1]],
            type: 'player',
            direction: 'down',
            layer: 2
        };
    }

    function createPlayerInBoard(board) {
        world[board][`${player.layer},${player.x},${player.y}`] = {
            sprite: 1,
            image: getSpriteImage(),
            color: [[0, 0, 255, .5], [255, 255, 255, 1]],
            type: 'player',
            direction: 'down',
            layer: 2
        };
    }

    function findPlayerSprite() {
        // Find player sprite on current board
        for (const key in placedSprites) {
            if (placedSprites[key].type === 'player') {
                const [layer, x, y] = key.split(',').map(Number);
                player.x = x;
                player.y = y;
                player.layer = layer;
                player.oldX = x;
                player.oldY = y;
                break; // Exit loop after finding the player
            }
        }
    }

    function addBoardToWorld(newBoard = false) {
        if (newBoard) world[currentBoard] = placedSprites; // Add the current board to the world object
        else world[currentBoard] = {}; // Initialize the current board in the world object
        console.log('World:', world);
    }

    function createWorldFromBoards() {
        world = {}; // Initialize the world object
        for (const [boardId, boardName] of boardList) {
            world[boardId] = {}; // Create an empty object for each board
            resetBoardHistory(boardId);
            // Initialize board settings with board name
            initializeBoardSettings(boardId, { boardName: boardName });
        }
        console.log('World:', world);
        console.log('Board Settings:', worldSaveData.boardSettings);
    }

    // ######################################
    // DRAWING FUNCTIONS
    // ######################################

    function showIntensityTooltip() {
        intensityTooltip.visible = true;
        if (intensityTooltip.timeout) clearTimeout(intensityTooltip.timeout);
        intensityTooltip.timeout = setTimeout(() => {
            intensityTooltip.visible = false;
            drawBoard();
        }, 800); // Fade after 0.8 seconds
        drawBoard();
    }

    function getSpriteImage() {
        const data = getDataFromSheet(currentSprite); // from sprite-sheet.js
        return data;
    }

    function rgba(colorArray) {
        return `rgba(${colorArray[0]}, ${colorArray[1]}, ${colorArray[2]}, ${colorArray[3]})`;
    }

    // Show a temporary message near the bottom of the canvas
    function showStatusMessage(message, duration = 2000) {
        if (!message) return;
        const container = document.getElementById('block') || document.body;
        let el = document.getElementById('canvasMessage');

        if (!el) {
            el = document.createElement('div');
            el.id = 'canvasMessage';
            el.style.position = 'absolute';
            el.style.left = '50%';
            el.style.bottom = '24px';
            el.style.transform = 'translateX(-50%)';
            el.style.padding = '10px 20px';
            el.style.borderRadius = '10px';
            el.style.background = 'rgba(0, 0, 0, 0.8)';
            el.style.color = '#fff';
            el.style.fontFamily = "'Fira Code', monospace";
            el.style.fontSize = '24px';
            el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.45)';
            el.style.pointerEvents = 'none';
            el.style.opacity = '0';
            el.style.transition = 'opacity 200ms ease-in-out';
            el.style.zIndex = '200';
            container.appendChild(el);
        }

        el.textContent = message;
        el.style.display = 'block';
        // force reflow to ensure transition runs
        void el.offsetWidth;
        el.style.opacity = '1';

        if (statusMessageTimeout) clearTimeout(statusMessageTimeout);
        statusMessageTimeout = setTimeout(() => {
            el.style.opacity = '0';
            statusMessageTimeout = setTimeout(() => {
                el.style.display = 'none';
            }, 250);
        }, Math.max(0, duration));
    }

    // DRAW EVERY TILE
    function drawBoard() {
        ctx.clearRect(0, 0, tilesX * tileSizeX + 1, tilesY * tileSizeY); // +1 to get rid of the line next to toolbar

        drawSpritesAt();
        drawCursor();
    }

    function drawSpritesAt(x = null, y = null) {
        // Collect and sort all placed sprite keys by layer (ascending)
        const sortedKeys = Object.keys(placedSprites)
            .map(key => key.split(',').map(Number)) // Convert "l,x,y" to [l, x, y]
            .sort(([l1], [l2]) => l1 - l2); // Sort by layer (ascending)

        for (const [l, sx, sy] of sortedKeys) {
            // Skip hidden layers
            if (hiddenLayers.has(l)) continue;

            const layerOpacity = getLayerOpacity(l);
            if (layerOpacity <= 0) continue;

            // If x and y are provided, only draw the sprite(s) at (x, y)
            if (x !== null && y !== null && (sx !== x || sy !== y)) continue;

            const spriteInfo = placedSprites[`${l},${sx},${sy}`];
            if (spriteInfo) {
                ctx.save();
                ctx.globalAlpha = layerOpacity;
                switch (spriteInfo.type) {
                    case 'passage':
                        ctx.save()
                        ctx.globalAlpha = layerOpacity * 0.5
                        ctx.fillStyle = rgba(spriteInfo.color[0]); // Set color for the passage
                        ctx.fillRect(sx * tileSizeX, sy * tileSizeY, tileSizeX, tileSizeY); // Draw the passage area
                        ctx.fillStyle = rgba(spriteInfo.color[1]); // Set color for the passage
                        ctx.fillRect(sx * tileSizeX + tileSizeX / 4, sy * tileSizeY + tileSizeX / 4, tileSizeX / 2, tileSizeX / 2); // Draw the passage area

                        //ctx.font = `${tileSizeY / 2}px Arial`;
                        ctx.font = `${tileSizeY}px Material Symbols Outlined`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = 'white'; // Text color
                        ctx.fillText('tools_ladder', sx * tileSizeX + tileSizeX / 2, sy * tileSizeY + tileSizeY / 2);
                        ctx.restore();
                        break;
                    case 'invisible':
                        ctx.save()
                        ctx.globalAlpha = layerOpacity * 0.7;
                        ctx.globalCompositeOperation = 'exclusion'; // Set composite mode to source-over
                        ctx.fillStyle = 'rgb(255, 0, 55)'; // Set color of invisible tile
                        ctx.fillRect(sx * tileSizeX, sy * tileSizeY, tileSizeX, tileSizeY);

                        ctx.font = `${tileSizeY}px Material Symbols Outlined`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = 'white'; // Text color
                        ctx.fillText('texture', sx * tileSizeX + tileSizeX / 2, sy * tileSizeY + tileSizeY / 2);
                        ctx.restore();
                        break;
                    default:
                        drawSprite(sx, sy, tileSizeX, tileSizeY, spriteInfo.sprite, spriteInfo.color);
                }
                ctx.restore();
            }
        }
    }

    // DRAW SINGLE TILE
    function DrawSingleTile(x, y) {
        ctx.clearRect(mouse.oldX * tileSizeX, mouse.oldY * tileSizeY, tileSizeX, tileSizeY);
        ctx.clearRect(x * tileSizeX, y * tileSizeY, tileSizeX, tileSizeY);
        drawSpritesAt(mouse.oldX, mouse.oldY);
        drawSpritesAt(x, y);
        drawCursor();
    }

    // draw the top cursor with mode and layer indicators
    function drawCursor() {
        const posX = cursorX * tileSizeX;
        const posY = cursorY * tileSizeY;

        // Determine cursor color based on mode
        let cursorColor = 'rgba(255, 10, 10, 0.8)'; // Default red for draw mode
        let showModeLabel = false;
        let modeLabel = '';

        switch (mouse.mode) {
            case 'fill':
                cursorColor = 'rgba(0, 100, 255, 0.8)'; // Blue
                break;
            case 'paint':
                cursorColor = 'rgba(12, 248, 0, 0.8)'; // Hot pink
                break;
            case 'lighten':
                showModeLabel = true;
                modeLabel = 'L';
                break;
            case 'darken':
                showModeLabel = true;
                modeLabel = 'D';
                break;
        }

        // Draw cursor rectangle
        ctx.beginPath();
        ctx.lineWidth = 2;

        if (showModeLabel) {
            // Special handling for lighten/darken - dark sides, dark top/bottom
            ctx.strokeStyle = 'rgba(58, 58, 58, 0.6)';
            ctx.beginPath();
            ctx.moveTo(posX + 1, posY + 1);
            ctx.lineTo(posX + 1, posY + tileSizeY - 1); // Left side
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(posX + tileSizeX - 1, posY + 1);
            ctx.lineTo(posX + tileSizeX - 1, posY + tileSizeY - 1); // Right side
            ctx.stroke();

            ctx.strokeStyle = 'rgba(57, 57, 57, 0.8)';
            ctx.beginPath();
            ctx.moveTo(posX + 1, posY + 1);
            ctx.lineTo(posX + tileSizeX - 1, posY + 1); // Top
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(posX + 1, posY + tileSizeY - 1);
            ctx.lineTo(posX + tileSizeX - 1, posY + tileSizeY - 1); // Bottom
            ctx.stroke();

            // Draw inner white square for better visibility
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.lineWidth = 1;
            ctx.strokeRect(posX + 4, posY + 4, tileSizeX - 8, tileSizeY - 8);
            ctx.lineWidth = 2; // Reset line width
        } else {
            ctx.strokeStyle = cursorColor;
            ctx.strokeRect(posX + 1, posY + 1, tileSizeX - 2, tileSizeY - 2);
        }

        // Draw layer number in upper right
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.font = 'bold 10px monospace';
        ctx.lineWidth = 2;
        const layerText = currentLayer.toString();
        const textX = posX + tileSizeX - 8;
        const textY = posY + 10;
        ctx.strokeText(layerText, textX, textY);
        ctx.fillText(layerText, textX, textY);

        // Draw mode label for lighten/darken in upper right (below layer number)
        if (showModeLabel) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.strokeStyle = 'rgba(57, 57, 57, 0.9)';
            ctx.font = 'bold 9px monospace';
            const modeLabelX = posX + tileSizeX - 8;
            const modeLabelY = posY + 20;
            ctx.strokeText(modeLabel, modeLabelX, modeLabelY);
            ctx.fillText(modeLabel, modeLabelX, modeLabelY);
        }

        // Draw temporary intensity tooltip (centered in cursor)
        if (intensityTooltip.visible) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.lineWidth = 1;
            const tooltipText = colorIntensity.toString();
            ctx.font = '16px monospace';
            const textWidth = ctx.measureText(tooltipText).width;
            const centerX = posX + (tileSizeX - textWidth) / 2;
            const centerY = posY + tileSizeY / 2 + 6;
            //ctx.strokeText(tooltipText, centerX, centerY);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.fillText(tooltipText, centerX, centerY);
        }
    }

    // ######################################
    // PLACE SPRITE FUNCTIONS
    // ######################################

    // Flood fill algorithm.
    // Normal mode: fills all connected tiles that share the same sprite number as the starting tile
    //   (null = empty tile, so starting on empty fills connected empty space).
    // fillAllMatching mode (Shift): replaces every tile on the current layer that has the same
    //   sprite number as the starting tile, regardless of connectivity.
    // Never overwrites the player tile.
    function floodFill(startX, startY, newSpriteData, fillAllMatching = false) {
        const startKey = `${currentLayer},${startX},${startY}`;
        const startTile = placedSprites[startKey] || null;
        const startSprite = startTile ? startTile.sprite : null; // null means empty tile

        // True if this tile should be replaced
        function matches(key) {
            const tile = placedSprites[key] || null;
            if (tile && tile.type === 'player') return false; // never overwrite the player
            const tileSprite = tile ? tile.sprite : null;
            return tileSprite === startSprite;
        }

        function buildPayload(key) {
            const existing = placedSprites[key] || null;
            return {
                ...newSpriteData,
                layer: currentLayer,
                oldKey: key,
                type: newSpriteData.type || (existing ? existing.type : 'wall'),
            };
        }

        const eraseMode = newSpriteData.type === 'empty';

        if (fillAllMatching) {
            // Replace (or erase) every matching tile on this layer (non-contiguous global replace)
            for (let x = 0; x < tilesX; x++) {
                for (let y = 0; y < tilesY; y++) {
                    const key = `${currentLayer},${x},${y}`;
                    if (matches(key)) setTile(key, eraseMode ? null : buildPayload(key));
                }
            }
        } else {
            // Standard iterative 4-directional flood fill
            const stack = [[startX, startY]];
            const visited = new Set();

            while (stack.length > 0) {
                const [x, y] = stack.pop();
                if (x < 0 || y < 0 || x >= tilesX || y >= tilesY) continue;
                const key = `${currentLayer},${x},${y}`;
                if (visited.has(key)) continue;
                visited.add(key);
                if (!matches(key)) continue;

                setTile(key, eraseMode ? null : buildPayload(key));
                stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
            }
        }

        drawBoard();
    }

    // grab the sprite at cursor when Enter key or right click
    function grabSprite(tileKey) {
        if (placedSprites[tileKey] !== undefined) {
            if (!key.ctrl) { // If the ctrl key isn't pressed then grab the sprite and color else just color
                currentSprite = placedSprites[tileKey].sprite;
                if (placedSprites[tileKey].type === 'player') {
                    type = 'wall';
                } else {
                    type = placedSprites[tileKey].type;
                }
                updateSpriteData(currentSprite);   // from sprite-editor.js
                updateType(type);                  // from toolbar.js
            }
            colors = placedSprites[tileKey].color; // color grab
            tileData = placedSprites[tileKey].data; // object data grab
            updateColor(colors); // from palette.js
        }
    }

    function deepCopyTile(tile) {
        if (tile === null || tile === undefined) return tile;
        if (typeof structuredClone === 'function') {
            try {
                return structuredClone(tile);
            } catch (err) {
                // Fallback
            }
        }
        return JSON.parse(JSON.stringify(tile));
    }

    function createEmptyHistory() {
        return {
            undoStack: [],
            redoStack: [],
            activeTransaction: null,
        };
    }

    function resetBoardHistory(boardId) {
        boardHistories[boardId] = createEmptyHistory();
        return boardHistories[boardId];
    }

    function getBoardHistory(boardId = currentBoard) {
        if (!boardHistories[boardId]) {
            return resetBoardHistory(boardId);
        }
        return boardHistories[boardId];
    }

    function recordHistoryEntry(entry) {
        if (suppressHistory) return;
        const history = getBoardHistory();
        if (history.activeTransaction) {
            history.activeTransaction.push(entry);
            return;
        }
        history.undoStack.push(entry);
        if (history.undoStack.length > historyLimit) {
            history.undoStack.shift();
        }
        history.redoStack.length = 0;
    }

    function beginHistoryTransaction() {
        const history = getBoardHistory();
        if (!history.activeTransaction) {
            history.activeTransaction = [];
        }
    }

    function commitHistoryTransaction() {
        const history = getBoardHistory();
        if (!history.activeTransaction || !history.activeTransaction.length) {
            history.activeTransaction = null;
            return;
        }
        const groupedEntry = {
            batch: history.activeTransaction.map((entry) => ({ ...entry }))
        };
        history.undoStack.push(groupedEntry);
        if (history.undoStack.length > historyLimit) {
            history.undoStack.shift();
        }
        history.redoStack.length = 0;
        history.activeTransaction = null;
    }

    function cancelHistoryTransaction() {
        const history = getBoardHistory();
        history.activeTransaction = null;
    }

    function setTile(tileKey, tileData, logHistory = true) {
        const previous = deepCopyTile(placedSprites[tileKey]);
        const next = tileData ? deepCopyTile(tileData) : null;

        if (next) {
            placedSprites[tileKey] = next;
        } else {
            delete placedSprites[tileKey];
        }

        if (logHistory) {
            recordHistoryEntry({
                key: tileKey,
                previous,
                next: next ? deepCopyTile(next) : null
            });
        }
    }

    function removeSprite(tileKey, logHistory = true) {
        if (!placedSprites[tileKey]) return;
        if (placedSprites[tileKey].type === 'player') return;
        setTile(tileKey, null, logHistory);
    }

    function clearHistory(targetBoardId = null) {
        if (targetBoardId !== null) {
            resetBoardHistory(targetBoardId);
            return;
        }
        if (boardList && boardList.length) {
            boardList.forEach(([boardId]) => {
                resetBoardHistory(boardId);
            });
        } else {
            Object.keys(boardHistories).forEach((boardId) => {
                resetBoardHistory(boardId);
            });
        }
        getBoardHistory(currentBoard);
    }

    function applyHistoryTile(tileKey, tileData) {
        if (tileData) {
            placedSprites[tileKey] = deepCopyTile(tileData);
        } else {
            delete placedSprites[tileKey];
        }
    }

    function applyHistoryEntry(entry, valueName) {
        if (entry.type === 'boardPlayerStart') {
            getCurrentBoardSettings().playerStart = { ...entry[valueName] };
            return;
        }
        applyHistoryTile(entry.key, entry[valueName]);
    }

    function refreshEditorAfterHistory() {
        findPlayerSprite();
        drawBoard();
        updateToolbar();
    }

    function undoAction() {
        const history = getBoardHistory();
        const entry = history.undoStack.pop();
        if (!entry) return;
        suppressHistory = true;
        if (entry.batch) {
            const reversed = [...entry.batch].reverse();
            reversed.forEach((item) => applyHistoryEntry(item, 'previous'));
        } else {
            applyHistoryEntry(entry, 'previous');
        }
        suppressHistory = false;
        history.redoStack.push(entry);
        refreshEditorAfterHistory();
    }

    function redoAction() {
        const history = getBoardHistory();
        const entry = history.redoStack.pop();
        if (!entry) return;
        suppressHistory = true;
        if (entry.batch) {
            entry.batch.forEach((item) => applyHistoryEntry(item, 'next'));
        } else {
            applyHistoryEntry(entry, 'next');
        }
        suppressHistory = false;
        history.undoStack.push(entry);
        refreshEditorAfterHistory();
    }

    function setBoardPlayerStart(playerStart) {
        const settings = getCurrentBoardSettings();
        const previous = { ...settings.playerStart };
        const next = { ...playerStart };
        settings.playerStart = next;
        recordHistoryEntry({
            type: 'boardPlayerStart',
            previous,
            next: { ...next }
        });
    }

    function nudgeBoard(direction) {
        const offsets = {
            up: [0, -1],
            down: [0, 1],
            left: [-1, 0],
            right: [1, 0]
        };
        const offset = offsets[direction];
        if (!offset) {
            throw new Error(`Unknown board nudge direction: ${direction}`);
        }
        const [dx, dy] = offset;
        const wrap = (coordinate, size) => ((coordinate % size) + size) % size;
        const moves = Object.entries(placedSprites).map(([oldKey, tile]) => {
            const match = /^(-?\d+),(-?\d+),(-?\d+)$/.exec(oldKey);
            if (!match || !tile || typeof tile !== 'object') {
                throw new Error(`Cannot nudge board: invalid tile entry "${oldKey}".`);
            }

            const [layer, x, y] = match.slice(1).map(Number);
            const newKey = `${layer},${wrap(x + dx, tilesX)},${wrap(y + dy, tilesY)}`;
            return { oldKey, newKey, tile };
        });

        const settings = getCurrentBoardSettings();
        const start = settings.playerStart;
        const nudgedPlayerStart = {
            ...start,
            x: wrap(start.x + dx, tilesX),
            y: wrap(start.y + dy, tilesY)
        };

        beginHistoryTransaction();
        try {
            moves.forEach(({ oldKey }) => setTile(oldKey, null));
            moves.forEach(({ newKey, tile }) => {
                const movedTile = deepCopyTile(tile);
                if (movedTile.oldKey !== undefined) movedTile.oldKey = newKey;
                setTile(newKey, movedTile);
            });
            setBoardPlayerStart(nudgedPlayerStart);
        } finally {
            commitHistoryTransaction();
        }

        world[currentBoard] = placedSprites;
        findPlayerSprite();
        drawBoard();
        showStatusMessage(`Board nudged ${direction}`);
    }

    function placeSprite(key, sprite, type, logHistory = true, options = {}) {
        const tileKey = key;
        const tilePayload = {
            sprite: sprite,
            color: colors,
            type: type,
            layer: currentLayer,
            oldKey: tileKey,
            data: {},
        };

        if (type === 'object' || type === 'sign') {
            tilePayload.data = {
                name: '',
                speed: 2,
                timer: 0,
                script: tileData.script || '',
                scriptIndex: 0,
                text: '',
            };
        }

        if (type === 'passage') {
            tilePayload.data = {
                speed: 1,
                board: currentBoard,
            };
        }

        if (type === 'item' || type === 'coin' || type === 'ammo') {
            tilePayload.data = {
                value: currentAmount,
            };
        }

        if (type === 'key') {
            tilePayload.data = {
                keyType: normalizeKeyType(options.keyType || currentKeyType),
            };
        }

        if (type === 'door') {
            tilePayload.data = {
                keyType: normalizeKeyType(options.keyType || currentDoorKeyType),
                message: options.message ?? '',
            };
        }

        setTile(tileKey, tilePayload, logHistory);
    }

    function updateToolbar() {
        toolbar(currentSprite, colors, currentLayer, mouse, hiddenLayers, handleToolbarClick, type, cursorX, cursorY, getLayerOpacity(3));
    }

    // ######################################
    // EVENT HANDLING FUNCTIONS
    // ######################################

    // Handle placing/removing sprites
    function handleTileClick(event) {
        const [x, y] = [mouse.x, mouse.y];
        const tileKey = `${currentLayer},${x},${y}`;
        [cursorX, cursorY] = [x, y];

        console.log(`mouse: cursor ${cursorX},${cursorY}`);

        switch (event.button) {
            case 2: // Right mouse button (Grab sprite)
                grabSprite(tileKey);
                break;
            case 0: // Left mouse button
                if (mouse.mode === 'draw') {
                    if (type === 'empty') {
                        removeSprite(tileKey); // Eraser mode: always delete
                    } else if (placedSprites[tileKey]) {
                        // Remove sprite if it exists (except player)
                        removeSprite(tileKey);
                    } else {
                        // Place sprite
                        placeSprite(tileKey, currentSprite, type); // Place sprite
                    }
                } else if (mouse.mode === 'fill') {
                    // Shift = fill ALL tiles on the layer with the same sprite (non-contiguous)
                    const fillAllMatching = event.shiftKey;

                    // Perform Flood Fill
                    beginHistoryTransaction();
                    try {
                        floodFill(cursorX, cursorY, {
                            sprite: currentSprite,
                            color: colors,
                            type: type,
                            data: getObjectData()
                        }, fillAllMatching);
                        commitHistoryTransaction();
                    } catch (err) {
                        console.error('Flood fill failed:', err);
                        cancelHistoryTransaction();
                    }

                    mouse.mode = 'draw'; // Reset mode after filling
                }

                else if (mouse.mode === 'darken') {
                    if (placedSprites[tileKey]) {
                        const updatedTile = deepCopyTile(placedSprites[tileKey]);
                        const factor = -colorIntensity / 100;
                        updatedTile.color = [
                            adjustColor(updatedTile.color[0], factor),
                            adjustColor(updatedTile.color[1], factor)
                        ];
                        setTile(tileKey, updatedTile);
                    }

                } else if (mouse.mode === 'lighten') {
                    if (placedSprites[tileKey]) {
                        const updatedTile = deepCopyTile(placedSprites[tileKey]);
                        const factor = colorIntensity / 100;
                        updatedTile.color = [
                            adjustColor(updatedTile.color[0], factor),
                            adjustColor(updatedTile.color[1], factor)
                        ];
                        setTile(tileKey, updatedTile);
                    }
                }
                break;
            case 1: // Middle mouse button (Adjust color)
                if (placedSprites[tileKey]) {
                    const updatedTile = deepCopyTile(placedSprites[tileKey]);
                    updatedTile.color = [
                        adjustColor(updatedTile.color[0], 0.1),
                        adjustColor(updatedTile.color[1], 0.1)
                    ];
                    setTile(tileKey, updatedTile);
                }
        }

        drawBoard();
        updateToolbar();
    }

    // Handles mouse clicks
    function handleClick(event) {
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        mouse.x = Math.floor(x / tileSizeX);
        mouse.y = Math.floor(y / tileSizeY);
        mouse.down = true;
        mouse.button = event.button;

        if (popup.active === false) { // possibly UPDATE
            handleTileClick(event);
            mouse.oldX = mouse.x;
            mouse.oldY = mouse.y;
        }
        else if (quickMenuPopups.has(popup.type)) {
            closePopup();
            mouse.down = false;
            return;
        }
        else {
            // handle toolbar clicks from toolbar.js
            //toolbarClicked(x, y);
            colors = currentColors;
            console.log('toolbar clicked');
        }
    }

    function handleMouseMove(event) {

        // detect possible changes in mouse position
        if (mouse.down) {
            const rect = canvas.getBoundingClientRect();
            const x = Math.floor((event.clientX - rect.left) / tileSizeX);
            const y = Math.floor((event.clientY - rect.top) / tileSizeY);

            if (mouse.x != x || mouse.y != y) {
                mouse.x = x;
                mouse.y = y;

                const now = Date.now(); // Current time in milliseconds

                //handleTileClick(event);
                if (mouse.mode === 'draw' || mouse.mode === 'darken' || mouse.mode === 'lighten' && // if mouse mode is draw and click is within drawing area and click delay is long enough
                    mouse.x >= 0 &&
                    mouse.y >= 0 &&
                    mouse.x < tilesX &&
                    mouse.y < tilesY &&
                    now - mouse.lastClick > mouse.clickDelay &&
                    popup.active === false) {
                    handleTileClick(event);
                    mouse.lastClick = now; // Update the last click time
                }
                mouse.oldX = x;
                mouse.oldY = y;
            }
        }
    }

    // callback function for loading game. Loads single boards
    function handleLoadedBoard(spriteSheetData, boardData) {
        placedSprites = boardData;
        addBoardToWorld(true); // Add the current board to the world object
        replaceSpriteSheet(spriteSheetData);

        findPlayerSprite(); // Find the player sprite on the current board

        hiddenLayers = new Set();

        console.log('Loaded Board');
        drawBoard();

        updateSpriteData(currentSprite);
        clearHistory();
    }

    function handleLoadedWorld(spriteSheetData, boardListData, worldData, worldSettingsData = {}, boardSettingsData = {}) {
        boardList = boardListData || boardList; // Load the board list
        world = worldData || world; // Load the world data

        worldSaveData.worldSettings = Object.keys(worldSettingsData).length ? worldSettingsData : worldSaveData.worldSettings;
        worldSaveData.boardSettings = JSON.parse(JSON.stringify(boardSettingsData || {}));
        const savedAnimations = worldSettingsData.animations || {};
        animationDefinitions = Array.isArray(savedAnimations.definitions) ? savedAnimations.definitions : [];
        animationFps = Number.isFinite(savedAnimations.fps)
            ? Math.max(1, Math.min(60, savedAnimations.fps))
            : 6;
        animationPlaybackMode = ['forward', 'backward', 'pingpong', 'shuffle'].includes(savedAnimations.playbackMode)
            ? savedAnimations.playbackMode
            : 'forward';
        worldSaveData.worldSettings.animations = {
            definitions: animationDefinitions,
            fps: animationFps,
            playbackMode: animationPlaybackMode
        };

        // Ensure every board has settings (fills in new defaults without overwriting existing values)
        boardList.forEach(([boardId, boardName]) => {
            initializeBoardSettings(boardId, { boardName: boardName });
        });

        // Sanity check for shared settings objects after load
        const seen = new Map();
        for (const boardId in worldSaveData.boardSettings) {
            const settingsObj = worldSaveData.boardSettings[boardId];
            if (seen.has(settingsObj)) {
                console.warn('handleLoadedWorld: shared board settings object detected for boards', seen.get(settingsObj), boardId);
            } else {
                seen.set(settingsObj, boardId);
            }
        }

        replaceSpriteSheet(spriteSheetData); // Load the sprite sheet data

        hiddenLayers = new Set();
        const firstBoardId = boardList?.[0]?.[0] || 1;
        currentBoard = firstBoardId; // Set the current board to the first one
        placedSprites = world[currentBoard] || {}; // Get the current board from the world object
        world[currentBoard] = placedSprites;

        findPlayerSprite(); // Find the player sprite on the current board

        console.log('Loaded World');
        drawBoard();

        updateSpriteData(currentSprite);
        clearHistory();
    }

    function handleToolbarClick(options = {}) {
        if (options.popup) {
            if (options.popup === 'spriteEditor') {
                openSpriteEditor();
                return;
            }
            if (options.popup === 'palette') {
                openPalette();
                return;
            }
            if (options.popup === 'spriteGallery') {
                spriteSelect();
                return;
            }
            if (options.popup === 'boardInfo') {
                boardInfo();
                return;
            }
            if (options.popup === 'audio') {
                audioImporter();
                return;
            }
            togglePopup(options.popup);
            return;
        }
        if (options.history === 'undo') {
            showStatusMessage('Undo');
            undoAction();
            return;
        }
        if (options.history === 'redo') {
            showStatusMessage('Redo');
            redoAction();
            return;
        }
        if (options.layer !== undefined) {
            currentLayer = options.layer;
            showStatusMessage(`Current layer ${currentLayer}`);
        }
        if (options.hidden !== undefined) hiddenLayers = options.hidden;
        if (options.type !== undefined) type = options.type;
        if (options.mode !== undefined) mouse.mode = options.mode;
        if (options.current !== undefined) {
            currentSprite = options.current;
            updateSpriteData(currentSprite);
        }
        if (options.layerOpacity3 !== undefined) {
            const settings = getCurrentBoardSettings();
            settings.layer3Opacity = options.layerOpacity3;
            showStatusMessage(`Layer 3 opacity set to ${Math.round(options.layerOpacity3 * 100)}%`);
        }
        if (options.worldInfo !== undefined) {
            worldInfo();
        }
        if (options.boardInfo !== undefined) {
            boardInfo();
        }
        if (options.audio !== undefined) {
            audioImporter();
        }

        console.log('current layer: ', currentLayer);
        console.log('hidden layers: ', hiddenLayers);
        console.log('sprite type: ', type);

        updateToolbar();
        drawBoard();
    };

    function openSpriteEditor() {
        openPopup('spriteContainer');
        popupCloseCallback = closeSpriteEditor;
        editSprite(currentSprite, (newIndex) => {
            currentSprite = newIndex;
            updateSpriteData(currentSprite);
            updateToolbar();
            drawBoard();
        }, closePopup);
    }

    function openPalette() {
        openPopup('paletteContainer');
        popupCloseCallback = () => {
            closePalette();
            colors = currentColors.map(color => color.slice());
            updateToolbar();
            drawBoard();
        };
        pickColor(closePopup);
    }

    function openObjectEditor(editType, script, tileKey) {
        openPopup('editorContainer');
        popupCloseCallback = () => {
            closeObjectEditor();
            enterPressed = false;
        };
        editObject(editType, script, tileKey, handleObjectScript, closePopup);
    }

    /*function handleToolbarClick(layer = currentLayer, hidden = hiddenLayers, spriteType = type) {
        currentLayer = layer;
        hiddenLayers = hidden;
        type = spriteType;
 
        console.log('current layer: ', currentLayer);
        console.log('hidden layers: ', hiddenLayers);
        console.log('sprite type: ', type);
 
        toolbar(currentSprite, colors, currentLayer, mouse, hiddenLayers, handleToolbarClick);
        drawBoard();
    }*/

    function handleObjectScript(data, key) {
        placedSprites[key].data.script = data;

        console.log('handle object script:', data);
    }

    // ######################################
    // POPUP FUNCTIONS 
    // ######################################

    function audioImporter() { // Show the audio importer popup
        if (popup.active) closePopup();

        const container = document.getElementById('audioImporterBox');
        if (!container) { console.warn('audioImporterBox not found'); return; }
        let activePreview = null;

        const setPreviewButtonState = (button, isPlaying) => {
            button.textContent = isPlaying ? 'stop' : 'play_arrow';
            button.title = isPlaying ? 'Stop preview' : 'Preview audio';
            button.setAttribute('aria-label', button.title);
        };

        const stopPreview = () => {
            if (!activePreview) return false;
            const preview = activePreview;
            activePreview = null;
            preview.handle?.stop();
            setPreviewButtonState(preview.button, false);
            return true;
        };

        // Render the current audio list
        function renderAudioList() {
            stopPreview();
            const list = document.getElementById('audioImportList');
            if (!list) return;
            list.innerHTML = '';
            const store = getAudioStore();
            const keys = Object.keys(store);
            if (keys.length === 0) {
                const empty = document.createElement('li');
                empty.className = 'audio-import-empty';
                empty.textContent = 'No audio imported yet.';
                list.appendChild(empty);
                return;
            }
            keys.forEach(key => {
                // key = 'audio/sfx/coin.ogg'
                const parts = key.split('/');
                const cat = parts[1];               // 'sfx' or 'music'
                const name = parts.slice(2).join('/');
                const li = document.createElement('li');
                li.className = 'audio-import-item';

                const label = document.createElement('span');
                label.className = 'audio-import-name';
                label.textContent = `[${cat}] ${name}`;

                const sizeLabel = document.createElement('span');
                sizeLabel.className = 'audio-import-size';
                const kb = (store[key].byteLength / 1024).toFixed(1);
                sizeLabel.textContent = `${kb} KB`;

                // buttons

                const previewBtn = document.createElement('button');
                previewBtn.className = 'material-symbols-outlined audio-preview-btn';
                setPreviewButtonState(previewBtn, false);
                previewBtn.onclick = async () => {
                    if (activePreview?.key === key) {
                        stopPreview();
                        return;
                    }

                    stopPreview();
                    const preview = { key, button: previewBtn, handle: null };
                    activePreview = preview;
                    setPreviewButtonState(previewBtn, true);
                    try {
                        const handle = await previewAudio(key, () => {
                            if (activePreview !== preview) return;
                            activePreview = null;
                            setPreviewButtonState(previewBtn, false);
                        });
                        if (activePreview !== preview) {
                            handle?.stop();
                            return;
                        }
                        if (!handle) {
                            activePreview = null;
                            setPreviewButtonState(previewBtn, false);
                            return;
                        }
                        preview.handle = handle;
                    } catch (error) {
                        if (activePreview === preview) {
                            activePreview = null;
                            setPreviewButtonState(previewBtn, false);
                        }
                        console.error('Audio preview failed:', error);
                        showStatusMessage(`Could not preview audio: ${name}`);
                    }
                };

                const copyBtn = document.createElement('button');
                copyBtn.className = 'material-symbols-outlined audio-copy-btn';
                copyBtn.title = 'Copy Name';
                copyBtn.textContent = 'content_copy';
                copyBtn.onclick = () => {
                    navigator.clipboard.writeText(name);
                    showStatusMessage(`Copied to clipboard: ${name}`);
                };

                const removeBtn = document.createElement('button');
                removeBtn.className = 'material-symbols-outlined audio-remove-btn';
                removeBtn.title = 'Remove';
                removeBtn.textContent = 'delete';
                removeBtn.onclick = () => {
                    removeAudioFromStore(key);
                    renderAudioList();
                };

                li.appendChild(previewBtn);
                li.appendChild(copyBtn);
                li.appendChild(label);
                li.appendChild(sizeLabel);
                li.appendChild(removeBtn);
                list.appendChild(li);
            });
        }

        renderAudioList();

        // Wire up the import button
        const importBtn = document.getElementById('importAudioButton');
        const fileInput = document.getElementById('audioFileInput');
        const nameInput = document.getElementById('audioNameInput');
        const categorySelect = document.getElementById('audioCategorySelect');

        // Remove old listeners by replacing the button
        const freshBtn = importBtn.cloneNode(true);
        importBtn.parentNode.replaceChild(freshBtn, importBtn);
        freshBtn.textContent = 'file_upload';

        freshBtn.onclick = () => {
            const file = fileInput.files[0];
            if (!file) { alert('Please select an audio file first.'); return; }
            const category = categorySelect ? categorySelect.value : 'sfx';
            const rawName = nameInput.value.trim() || file.name;
            // Normalise: keep only the filename, strip path
            const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_');

            file.arrayBuffer().then(buffer => {
                addAudioToStore(category, safeName, new Uint8Array(buffer));
                fileInput.value = '';
                nameInput.value = '';
                renderAudioList();
                showStatusMessage(`Audio imported: ${safeName}`);
            });
        };

        // Close on Escape
        const handleClose = (event) => {
            if (!popup.active || popup.type !== 'audioImporterBox') {
                removePopupKeydownHandler();
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!stopPreview()) closePopup();
            }
        };
        addPopupKeydownHandler(handleClose);
        popupCloseCallback = stopPreview;

        // Wire close button
        const closeBtn = document.getElementById('audioImporterClose');
        if (closeBtn) closeBtn.onclick = () => closePopup();

        popup.active = true;
        popup.type = 'audioImporterBox';
        overlay.style.display = 'block';
        container.style.display = 'flex';
    }


    function boardInfo() { // Show the board info popup
        if (popup.active) closePopup();

        const boardInfoContainer = document.getElementById('boardInfoBox');
        const boardInfoContent = document.getElementById('boardInfoContent');

        if (!boardInfoContainer || !boardInfoContent) {
            console.warn('Board info popup container is missing.');
            return;
        }

        const boardId = currentBoard;
        const currentBoardData = boardList.find(board => board[0] === boardId);
        const boardName = currentBoardData ? currentBoardData[1] : `Board ${boardId}`;

        // Load the stored settings for this board but operate on a local clone
        // inside the popup UI to avoid accidental mutations that could affect
        // other boards if references were shared. We'll write back a cloned
        // object when the popup closes or on explicit sync.
        const storedSettings = initializeBoardSettings(boardId, { boardName: boardName });

        // Diagnostic: warn if the stored settings object is the same reference
        // as any other board's settings (shouldn't happen). This helps track
        // down cases where multiple boards point to one object.
        for (const otherId in worldSaveData.boardSettings) {
            if (Number(otherId) === Number(boardId)) continue;
            if (worldSaveData.boardSettings[otherId] === storedSettings) {
                console.warn('Shared settings reference detected between boards', boardId, otherId);
            }
        }

        const settings = JSON.parse(JSON.stringify(storedSettings));
        if (settings.nightmode !== undefined && settings.nightMode === undefined) {
            settings.nightMode = settings.nightmode;
            delete settings.nightmode;
        }

        // Build the UI inside the popup dynamically so it matches current data

        // Inputs
        const nameInput = document.getElementById('boardInfoName');
        const bulletLimitInput = document.getElementById('boardInfoBulletLimit');
        const startXInput = document.getElementById('boardInfoStartX');
        const startYInput = document.getElementById('boardInfoStartY');
        const startLayerInput = document.getElementById('boardInfoStartLayer');
        // Checkboxes
        const reenterInput = document.getElementById('boardInfoReenter');
        const darkInput = document.getElementById('boardInfoDark');
        const nightInput = document.getElementById('boardInfoNight');
        const lockedInput = document.getElementById('boardInfoLocked');
        const canAttackInput = document.getElementById('boardInfoCanAttack');
        const canResetInput = document.getElementById('boardInfoCanReset');
        const canSaveInput = document.getElementById('boardInfoCanSave');
        // Linked board dropdowns
        const northInput = document.getElementById('boardInfoNorth');
        const eastInput = document.getElementById('boardInfoEast');
        const southInput = document.getElementById('boardInfoSouth');
        const westInput = document.getElementById('boardInfoWest');
        // Script editor
        const scriptEditorHost = document.getElementById('boardInfoScript');
        let scriptEditor = null;

        // Populate board dropdowns with current board list
        const populateBoardSelect = (selectEl, currentValue) => {
            if (!selectEl) return;
            selectEl.innerHTML = '';
            const noneOption = document.createElement('option');
            noneOption.value = 'none';
            noneOption.textContent = 'None';
            selectEl.appendChild(noneOption);

            boardList.forEach(([id, name]) => {
                const opt = document.createElement('option');
                opt.value = id;
                opt.textContent = `${id}: ${name}`;
                selectEl.appendChild(opt);
            });

            const normalized = currentValue === null || currentValue === undefined ? 'none' : String(currentValue);
            selectEl.value = normalized;
        };

        populateBoardSelect(northInput, settings.linkedBoards?.north);
        populateBoardSelect(eastInput, settings.linkedBoards?.east);
        populateBoardSelect(southInput, settings.linkedBoards?.south);
        populateBoardSelect(westInput, settings.linkedBoards?.west);

        // Populate values
        nameInput.value = settings.boardName || boardName;
        bulletLimitInput.value = settings.bulletLimit || 0;
        startXInput.value = settings.playerStart?.x ?? 0;
        startYInput.value = settings.playerStart?.y ?? 0;
        startLayerInput.value = settings.playerStart?.layer ?? 2;
        reenterInput.checked = !!settings.reenterWhenHurt;
        darkInput.checked = !!settings.dark; // NOT IMPLEMENTED YET
        nightInput.checked = !!settings.nightMode; // nightMode is a boolean, defaulting to false if undefined
        lockedInput.checked = !!settings.playerLocked; // playerLocked is a boolean, defaulting to false if undefined
        canAttackInput.checked = !!settings.playerCanAttack; // playerCanAttack is a boolean, defaulting to false if undefined
        canResetInput.checked = !!settings.canReset;
        canSaveInput.checked = !!settings.canSave;
        scriptEditor = new EditorView({
            doc: settings.boardScript || '',
            extensions: [
                basicSetup,
                EditorView.lineWrapping,
                scriptLanguage,
                scriptHighlightStyle,
                boardScriptEditorTheme,
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) settings.boardScript = update.state.doc.toString();
                })
            ],
            parent: scriptEditorHost
        });

        // Event handlers to keep data in sync
        nameInput.oninput = () => {
            const newName = nameInput.value.trim() || `Board ${boardId}`;
            settings.boardName = newName;
            if (currentBoardData) currentBoardData[1] = newName;
        };

        bulletLimitInput.oninput = () => {
            const parsed = parseInt(bulletLimitInput.value, 10);
            settings.bulletLimit = Number.isFinite(parsed) ? parsed : 0;
        };

        const updatePlayerStart = () => {
            settings.playerStart = {
                x: parseInt(startXInput.value, 10) || 0,
                y: parseInt(startYInput.value, 10) || 0,
                layer: parseInt(startLayerInput.value, 10) || 2
            };
        };
        startXInput.oninput = updatePlayerStart;
        startYInput.oninput = updatePlayerStart;
        startLayerInput.oninput = updatePlayerStart;

        reenterInput.onchange = () => {
            settings.reenterWhenHurt = reenterInput.checked;
        };

        darkInput.onchange = () => {
            settings.dark = darkInput.checked;
        };

        nightInput.onchange = () => {
            settings.nightMode = nightInput.checked;
        };

        lockedInput.onchange = () => {
            settings.playerLocked = lockedInput.checked;
        };

        canAttackInput.onchange = () => {
            settings.playerCanAttack = canAttackInput.checked;
        };

        const parseLinkedBoardValue = (input) => {
            if (!input) return null;
            const val = input.value;
            if (val === 'none' || val === '') return null;
            const parsed = parseInt(val, 10);
            return Number.isFinite(parsed) ? parsed : null;
        };

        const updateLinkedBoards = () => {
            settings.linkedBoards = {
                north: parseLinkedBoardValue(northInput),
                east: parseLinkedBoardValue(eastInput),
                south: parseLinkedBoardValue(southInput),
                west: parseLinkedBoardValue(westInput)
            };
        };
        [northInput, eastInput, southInput, westInput].forEach((input) => {
            if (!input) return;
            input.onchange = updateLinkedBoards;
        });

        const syncBoardInfoSettings = () => {
            settings.boardName = nameInput.value.trim() || `Board ${boardId}`;
            settings.bulletLimit = Number.isFinite(parseInt(bulletLimitInput.value, 10)) ? parseInt(bulletLimitInput.value, 10) : 0;
            settings.playerStart = {
                x: Number.isFinite(parseInt(startXInput.value, 10)) ? parseInt(startXInput.value, 10) : 0,
                y: Number.isFinite(parseInt(startYInput.value, 10)) ? parseInt(startYInput.value, 10) : 0,
                layer: Number.isFinite(parseInt(startLayerInput.value, 10)) ? parseInt(startLayerInput.value, 10) : 2,
            };
            settings.reenterWhenHurt = reenterInput.checked;
            settings.dark = darkInput.checked;
            settings.nightMode = nightInput.checked;
            settings.playerLocked = lockedInput.checked;
            settings.playerCanAttack = canAttackInput.checked;
            updateLinkedBoards();
            settings.boardScript = scriptEditor.state.doc.toString();
            worldSaveData.boardSettings[boardId] = JSON.parse(JSON.stringify(settings));
        };

        [nameInput, bulletLimitInput, startXInput, startYInput, startLayerInput, reenterInput, darkInput, nightInput, lockedInput, canAttackInput, northInput, eastInput, southInput, westInput].forEach((input) => {
            if (!input) return;
            input.onchange = syncBoardInfoSettings;
        });

        const handleClose = (event) => {
            if (!popup.active || popup.type !== 'boardInfoBox') {
                removePopupKeydownHandler();
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                closePopup();
            }
        };
        addPopupKeydownHandler(handleClose);
        popupCloseCallback = () => {
            syncBoardInfoSettings();
            worldSaveData.boardSettings[boardId] = JSON.parse(JSON.stringify(settings));
            scriptEditor.destroy();
            scriptEditor = null;
            console.log('Saved board settings for board', boardId, worldSaveData.boardSettings[boardId]);
        };

        popup.active = true;
        popup.type = 'boardInfoBox';
        overlay.style.display = 'block';
        boardInfoContainer.style.display = 'flex';
        requestAnimationFrame(() => {
            boardInfoContent.focus();
            scriptEditor?.requestMeasure();
        });
        const boardCloseBtn = document.getElementById('boardInfoClose');
        if (boardCloseBtn) boardCloseBtn.onclick = () => closePopup();
        addPopupOutsideClickHandler();
    }

    function colorToHex(color) {
        return `#${color.slice(0, 3)
            .map(channel => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, '0'))
            .join('')}`;
    }

    function hexToColor(hex) {
        return [
            parseInt(hex.slice(1, 3), 16),
            parseInt(hex.slice(3, 5), 16),
            parseInt(hex.slice(5, 7), 16),
            1
        ];
    }

    function openSpritePicker({
        initialSprite = currentSprite,
        initialColors = colors,
        showColorControls = false
    } = {}) {
        const spriteContainer = document.getElementById('selectSpriteBox');
        const gallery = document.getElementById('spriteGallery');
        const spriteIndexDisplay = document.getElementById('spriteHoverIndex');
        const spriteSheetLength = spriteContainer?.querySelector('.spriteSheetLength');
        const monochromeToggle = spriteContainer?.querySelector('#spriteMonochromeToggle');
        const colorControls = spriteContainer?.querySelector('#spritePickerColors');
        const darkColorInput = spriteContainer?.querySelector('#spritePickerDarkColor');
        const lightColorInput = spriteContainer?.querySelector('#spritePickerLightColor');
        const recentColorList = spriteContainer?.querySelector('#spritePickerRecentColors');
        const closeButton = spriteContainer?.querySelector('#selectSpriteClose');

        if (!spriteContainer || !gallery || !spriteIndexDisplay || !spriteSheetLength ||
            !monochromeToggle || !colorControls || !darkColorInput || !lightColorInput ||
            !recentColorList || !closeButton) {
            throw new Error('Sprite selector is missing required controls.');
        }

        const spriteSheet = getSpriteSheet();
        const selectedColors = initialColors.map(color => color.slice());
        const previousState = {
            active: popup.active,
            type: popup.type,
            overlayDisplay: overlay.style.display,
            focusTarget: document.activeElement,
            keydownHandler: popupKeydownHandler,
            outsideClickHandler: popupOutsideClickHandler
        };

        removePopupKeydownHandler();
        removePopupOutsideClickHandler();

        return new Promise(resolve => {
            let finished = false;
            const finish = result => {
                if (finished) return;
                finished = true;

                document.removeEventListener('keydown', handleKeydown, true);
                document.removeEventListener('mousedown', handleOutsideClick, true);
                monochromeToggle.removeEventListener('change', renderSpriteGallery);
                darkColorInput.removeEventListener('change', updateDarkColor);
                lightColorInput.removeEventListener('change', updateLightColor);
                closeButton.removeEventListener('click', cancel);

                spriteContainer.style.display = 'none';
                popup.active = previousState.active;
                popup.type = previousState.type;
                overlay.style.display = previousState.overlayDisplay;

                if (previousState.keydownHandler) {
                    popupKeydownHandler = previousState.keydownHandler;
                    document.addEventListener('keydown', previousState.keydownHandler);
                }
                if (previousState.outsideClickHandler) {
                    popupOutsideClickHandler = previousState.outsideClickHandler;
                    document.addEventListener('mousedown', previousState.outsideClickHandler);
                }

                if (previousState.focusTarget?.isConnected && previousState.focusTarget.focus) {
                    previousState.focusTarget.focus();
                } else {
                    canvas.focus();
                }
                resolve(result);
            };

            const cancel = () => finish(null);
            const handleKeydown = event => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                event.stopImmediatePropagation();
                cancel();
            };
            const handleOutsideClick = event => {
                if (spriteContainer.contains(event.target)) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                cancel();
            };
            const updateDarkColor = () => {
                selectedColors[0] = hexToColor(darkColorInput.value);
                renderSpriteGallery();
            };
            const updateLightColor = () => {
                selectedColors[1] = hexToColor(lightColorInput.value);
                renderSpriteGallery();
            };
            const renderRecentColors = () => {
                recentColorList.replaceChildren();
                const recentColors = getRecentColors();
                if (!recentColors.length) {
                    const emptyMessage = document.createElement('span');
                    emptyMessage.className = 'sprite-picker-recent-empty';
                    emptyMessage.textContent = 'None yet';
                    recentColorList.appendChild(emptyMessage);
                    return;
                }

                recentColors.forEach((color, index) => {
                    const pair = document.createElement('span');
                    pair.className = 'sprite-picker-recent-pair';
                    ['dark', 'light'].forEach((target, colorIndex) => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = target === 'dark' ? 'D' : 'L';
                        button.style.backgroundColor = `rgba(${color.join(',')})`;
                        button.setAttribute('aria-label', `Set ${target} color to recent color ${index + 1}`);
                        button.title = `Set ${target} color to recent color ${index + 1}`;
                        button.addEventListener('click', () => {
                            selectedColors[colorIndex] = color.slice();
                            const input = colorIndex === 0 ? darkColorInput : lightColorInput;
                            input.value = colorToHex(color);
                            renderSpriteGallery();
                        });
                        pair.appendChild(button);
                    });
                    recentColorList.appendChild(pair);
                });
            };
            const selectSprite = index => {
                finish({
                    sprite: index,
                    colors: selectedColors.map(color => color.slice())
                });
            };
            const renderSpriteGallery = () => createSpriteGallery(
                spriteSheet,
                selectedColors,
                monochromeToggle.checked,
                initialSprite,
                selectSprite
            );

            popup.active = true;
            popup.type = 'selectSpriteBox';
            overlay.style.display = 'block';
            spriteContainer.style.display = 'flex';
            spriteSheetLength.textContent = `(${spriteSheet.length}/${tileSetLength})`;
            colorControls.hidden = !showColorControls;
            darkColorInput.value = colorToHex(selectedColors[0]);
            lightColorInput.value = colorToHex(selectedColors[1]);

            monochromeToggle.addEventListener('change', renderSpriteGallery);
            darkColorInput.addEventListener('change', updateDarkColor);
            lightColorInput.addEventListener('change', updateLightColor);
            closeButton.addEventListener('click', cancel);
            document.addEventListener('keydown', handleKeydown, true);
            document.addEventListener('mousedown', handleOutsideClick, true);

            renderRecentColors();
            renderSpriteGallery();
            gallery.querySelector('.sprite-item.selected')?.focus();
        });
    }

    async function spriteSelect() {
        const selection = await openSpritePicker({
            initialSprite: currentSprite,
            initialColors: colors
        });
        if (!selection) return;

        currentSprite = selection.sprite;
        updateSpriteData(currentSprite);
        updateToolbar();
    }

    function openAnimationEditor({
        initialAnimations = animationDefinitions,
        initialFps = animationFps,
        initialPlaybackMode = animationPlaybackMode,
        onSave = (animations, fps, playbackMode) => {
            animationDefinitions = animations;
            animationFps = fps;
            animationPlaybackMode = playbackMode;
            worldSaveData.worldSettings.animations = {
                definitions: JSON.parse(JSON.stringify(animations)),
                fps,
                playbackMode
            };
            console.log('Saved animation definitions:', { fps, playbackMode, animations });
        }
    } = {}) {
        const container = document.getElementById('animationEditor');
        if (!container) throw new Error('Animation editor popup is missing.');

        const animationEditor = createAnimationEditor({
            initialAnimations,
            initialFps,
            initialPlaybackMode,
            initialSprite: currentSprite,
            pickSprite: async frame => {
                container.style.display = 'none';
                try {
                    return await openSpritePicker({
                        initialSprite: frame.sprite,
                        initialColors: frame.colors,
                        showColorControls: true
                    });
                } finally {
                    if (popup.active && popup.type === 'animationEditor') {
                        container.style.display = 'flex';
                    }
                }
            },
            onSave,
            onRequestClose: closePopup
        });

        openPopup('animationEditor');
        popupCloseCallback = animationEditor.save;
        addPopupOutsideClickHandler();
        addPopupKeydownHandler(event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            closePopup();
        });
        animationEditor.open();
    }

    function createSpriteGallery(spriteSheet, colorPair, monochrome, selectedSprite, onSpriteSelect) {
        console.log('Creating sprite gallery...', spriteSheet);
        const gallery = document.getElementById('spriteGallery');
        const spriteIndexDisplay = document.getElementById('spriteHoverIndex');

        gallery.innerHTML = ''; // Clear any existing content
        spriteIndexDisplay.textContent = 'Hover a sprite to see its index';

        const emptySprite = Array(16).fill().map(() => Array(16).fill(2));
        const darkColor = monochrome ? [48, 48, 48, 1] : colorPair[0];
        const lightColor = monochrome ? [250, 250, 250, 1] : colorPair[1];
        for (let index = 1; index < spriteSheet.length; index++) {
            const spriteElement = document.createElement('button');
            spriteElement.type = 'button';
            spriteElement.classList.add('sprite-item');
            spriteElement.setAttribute('aria-label', `Select sprite ${index}`);
            spriteElement.style.width = `${tileSizeX}px`;
            spriteElement.style.height = `${tileSizeY}px`;
            if (index === selectedSprite) spriteElement.classList.add('selected');
            spriteElement.addEventListener('pointerenter', () => {
                spriteIndexDisplay.textContent = `Sprite: ${index}`;
            });

            const spriteCanvas = document.createElement('canvas');
            spriteCanvas.width = tileSizeX;
            spriteCanvas.height = tileSizeY;
            spriteCanvas.getContext('2d').putImageData(
                convertToImageData(getDataFromSheet(index) ?? emptySprite, darkColor, lightColor),
                0,
                0
            );
            spriteElement.appendChild(spriteCanvas);
            spriteElement.addEventListener('click', () => onSpriteSelect(index));

            gallery.appendChild(spriteElement);
        };
    }

    function boardSelect(onlySelect = false, key = `${currentLayer},${mouse.x},${mouse.y}`, selected) { //  Board selector. This is a popup that allows the user to select a board from the list of boards.
        popup.active = true;
        popup.type = 'boardSelect';

        overlay.style.display = 'block';

        const addButton = document.getElementById('addBoardButton');
        const selectContainer = document.getElementById('boardSelect');
        const listItems = document.getElementById('boardListItems');
        let boardSelected = ''; // Variable to store the selected board
        let focusedIndex = boardList.findIndex((item) => item[0] === (selected ?? currentBoard));
        if (focusedIndex < 0) focusedIndex = 0;

        listItems.innerHTML = ''; // Clear previous items
        listItems.tabIndex = 0;
        listItems.setAttribute('role', 'listbox');
        listItems.setAttribute('aria-label', 'Boards');

        boardList.forEach((item, index) => {
            const listItem = document.createElement('li');
            listItem.textContent = item[1]; // Display the name of the board
            listItem.setAttribute('role', 'option');
            listItem.setAttribute('aria-selected', String(index === focusedIndex));
            if (index === focusedIndex) listItem.classList.add('selected');
            if (item[0] === selected) { // append <strong> Selected </strong> to the selected board
                listItem.innerHTML = `${item[1]} <span class="selectedBoard">Selected</span>`;
            }

            listItem.onclick = () => {
                if (!onlySelect) {
                    currentBoard = item[0]; // Set the selected board
                    console.log('Selected Board: ', currentBoard);
                    showStatusMessage(`Selected Board: ${item[1]} (ID: ${item[0]})`); // Show status message with board name and ID
                    placedSprites = world[currentBoard]; // Get the selected board from the world object
                    findPlayerSprite(); // Find the player sprite on the selected board
                    updateToolbar();
                    drawBoard();
                }
                boardSelected = item[0]; // Store the selected board ID

                popup.active = false;
                overlay.style.display = 'none';
                selectContainer.style.display = 'none';
                canvas.focus();

                if (onlySelect) placedSprites[key].data.board = boardSelected; // Set the board ID for the passage
                console.log('Selected Board ID: ', boardSelected); // Log the selected board ID
                //if (onlySelect) return boardSelected; // Return the selected board ID if only selecting
            };
            listItems.appendChild(listItem);
        });
        const updateBoardSelection = () => {
            Array.from(listItems.children).forEach((listItem, index) => {
                const isFocused = index === focusedIndex;
                listItem.classList.toggle('selected', isFocused);
                listItem.setAttribute('aria-selected', String(isFocused));
            });
        };
        addPopupKeydownHandler((event) => {
            if (!popup.active || popup.type !== 'boardSelect') {
                removePopupKeydownHandler();
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                closePopup();
                return;
            }
            if (event.target !== listItems) return;

            if (event.key === 'Enter') {
                event.preventDefault();
                listItems.children[focusedIndex]?.click();
                return;
            }

            let direction = 0;
            if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') direction = -1;
            if (event.key === 'ArrowDown' || event.key === 'ArrowRight') direction = 1;
            if (direction === 0 || listItems.children.length === 0) return;

            event.preventDefault();
            focusedIndex = (focusedIndex + direction + listItems.children.length) % listItems.children.length;
            updateBoardSelection();
            listItems.children[focusedIndex].scrollIntoView({ block: 'nearest' });
        });
        addButton.onclick = () => { // Add new board button
            const newBoardName = prompt('Enter new board name:');
            if (newBoardName) {
                const newBoardId = boardList.length + 1; // Simple ID generation
                boardList.push([newBoardId, newBoardName]);
                world[newBoardId] = {}; // Initialize the new board in the world object
                clearHistory(newBoardId);
                createPlayerInBoard(newBoardId); // Create player in the new board
                // Initialize board settings for the new board
                initializeBoardSettings(newBoardId, {
                    boardName: newBoardName,
                    playerStart: { x: 10, y: 5, layer: 2 }
                });
                console.log('New Board Added: ', newBoardId, newBoardName);
                console.log('Board Settings:', worldSaveData.boardSettings[newBoardId]);

                boardSelect(); // Refresh the board selector to show the new board
            }
        }
        selectContainer.style.display = 'block';
        listItems.focus();
        const boardSelectCloseBtn = document.getElementById('boardSelectClose');
        if (boardSelectCloseBtn) boardSelectCloseBtn.onclick = () => closePopup();
    }

    function selectAmount(string, current = 0, tileKey) { // popup to select a number for an item tile and return it
        popup.active = true;
        popup.type = 'selectAmount';

        overlay.style.display = 'block';

        const selectContainer = document.getElementById('selectAmount');
        const inputField = document.createElement('input'); // Create a new input field
        const confirmButton = document.createElement('button'); // Create a new button

        selectContainer.style.display = 'flex';
        selectContainer.innerHTML = `<strong>${string}</strong>`; // Set the title of the popup
        selectContainer.appendChild(inputField); // Append the input field to the popup
        selectContainer.appendChild(confirmButton); // Append the button to the popup
        // add or wire close button for this popup
        let selectCloseBtn = document.getElementById('selectAmountClose');
        if (!selectCloseBtn) {
            selectCloseBtn = document.createElement('button');
            selectCloseBtn.className = 'material-symbols-outlined popup-close-btn';
            selectCloseBtn.id = 'selectAmountClose';
            selectCloseBtn.title = 'Close (Esc)';
            selectCloseBtn.textContent = 'close';
            selectContainer.appendChild(selectCloseBtn);
        }
        selectCloseBtn.onclick = () => {
            popup.active = false;
            overlay.style.display = 'none';
            selectContainer.style.display = 'none';
            canvas.focus();
        };
        selectContainer.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === 'Escape') { // If Enter key is pressed
                const amount = parseInt(inputField.value, 10); // Get the value from the input field
                if (!isNaN(amount)) {
                    currentAmount = amount; // Set the current amount to the input value
                    placedSprites[tileKey].data.value = currentAmount; // Set the amount in the placed sprite data
                    popup.active = false; // Close the popup
                    overlay.style.display = 'none'; // Hide the overlay
                    selectContainer.style.display = 'none'; // Hide the popup container
                    canvas.focus(); // Focus back on the canvas
                }
            }
        });

        inputField.type = 'number'; // Set the type to number
        inputField.value = current; // Set the current amount in the input field
        inputField.classList.add('inputField'); // Add a class for styling
        inputField.focus(); // Focus on the input field

        confirmButton.textContent = 'Confirm'; // Set button text
        confirmButton.classList.add('inputField'); // Add a class for styling
        confirmButton.onclick = () => {
            const amount = parseInt(inputField.value, 10); // Get the value from the input field
            if (!isNaN(amount)) {
                currentAmount = amount; // Set the current amount to the input value
                placedSprites[tileKey].data.value = currentAmount; // Set the amount in the placed sprite data
                popup.active = false; // Close the popup
                overlay.style.display = 'none'; // Hide the overlay
                selectContainer.style.display = 'none'; // Hide the popup container
                canvas.focus(); // Focus back on the canvas
            } else {
                alert('Please enter a valid number!'); // Alert if not a number
            }
        };
    }

    function selectPushType(current = 'ANY', tileKey) { // Push tile types popup
        popup.active = true;
        popup.type = 'pushType';

        overlay.style.display = 'block';

        const selectContainer = document.getElementById('pushType');
        selectContainer.style.display = 'flex';
        selectContainer.innerHTML = `<strong>Select Push Tile Type:</strong>`;

        const options = ['EW', 'NS', 'ANY']; // Push tile types options (east-west, north-south, any direction)
        const optionInputs = [];
        let selectedIndex = options.indexOf(current); // Index for which button is selected when using keyboard
        if (selectedIndex < 0) selectedIndex = options.indexOf('ANY');

        const updateSelection = () => {
            optionInputs.forEach((input, index) => {
                input.checked = index === selectedIndex;
            });
        };
        const selectOption = (index) => {
            placedSprites[tileKey].data.pushType = options[index];
            showStatusMessage(`Push tile type set to: ${options[index]}`);
            closePopup();
        };

        options.forEach(option => {
            const label = document.createElement('label');
            label.className = 'push-type-option';

            const input = document.createElement('input');
            input.type = 'radio';
            input.name = 'pushTileType';
            input.value = option;
            input.checked = option === options[selectedIndex];
            input.addEventListener('change', () => {
                selectedIndex = options.indexOf(option);
                selectOption(selectedIndex);
            });

            const text = document.createElement('span');
            text.textContent = option;

            label.append(input, text);
            selectContainer.appendChild(label);
            optionInputs.push(input);
        });

        selectContainer.onkeydown = (event) => {
            if (event.key === 'Escape') { // Esc key. Close. No change
                event.preventDefault();
                closePopup();
                return;
            }
            if (event.key === 'Enter') { // Select current option then close
                if (event.target.id === 'pushTypeClose') return;
                event.preventDefault();
                const focusedOptionIndex = optionInputs.indexOf(event.target);
                selectOption(focusedOptionIndex >= 0 ? focusedOptionIndex : selectedIndex);
                return;
            }

            if (/^[1-3]$/.test(event.key)) { // Number keys (1,2,3). Select one of the options then close
                event.preventDefault();
                selectOption(Number(event.key) - 1);
                return;
            }

            let direction = 0;
            if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') direction = -1; // Arrow keys to select an option.
            if (event.key === 'ArrowDown' || event.key === 'ArrowRight') direction = 1;
            if (direction !== 0) {
                event.preventDefault();
                selectedIndex = (selectedIndex + direction + options.length) % options.length;
                updateSelection();
            }
        };

        selectContainer.tabIndex = 0;
        selectContainer.focus();
        // add or wire close button for select/push popup (shares selectAmount container)
        let selectCloseBtn = document.getElementById('pushTypeClose');
        if (!selectCloseBtn) {
            selectCloseBtn = document.createElement('button');
            selectCloseBtn.className = 'material-symbols-outlined popup-close-btn';
            selectCloseBtn.id = 'pushTypeClose';
            selectCloseBtn.title = 'Close (Esc)';
            selectCloseBtn.textContent = 'close';
            selectContainer.appendChild(selectCloseBtn);
        }
        selectCloseBtn.onclick = () => closePopup();
    }

    function configureKeyDoor(tileKey, tileType, existingTile = null) {
        const container = document.getElementById('keyDoorConfig');
        const title = document.getElementById('keyDoorTitle');
        const keyTypeSelect = document.getElementById('keyDoorType');
        const messageRow = document.getElementById('keyDoorMessageRow');
        const messageInput = document.getElementById('keyDoorMessage');
        const confirmButton = document.getElementById('keyDoorConfirm');
        const cancelButton = document.getElementById('keyDoorCancel');
        const closeButton = document.getElementById('keyDoorClose');
        const isDoor = tileType === 'door';

        if (!container || !title || !keyTypeSelect || !messageRow || !messageInput ||
            !confirmButton || !cancelButton || !closeButton) {
            throw new Error('Key and door configuration popup is missing required controls.');
        }

        const initialKeyType = normalizeKeyType(
            existingTile?.data?.keyType || (isDoor ? currentDoorKeyType : currentKeyType)
        );
        keyTypeSelect.replaceChildren();
        KEY_TYPES.forEach((keyType) => {
            const option = document.createElement('option');
            option.value = keyType;
            option.textContent = `${keyType[0].toUpperCase()}${keyType.slice(1)}`;
            keyTypeSelect.appendChild(option);
        });
        keyTypeSelect.value = initialKeyType;

        title.textContent = existingTile
            ? `Edit ${isDoor ? 'Door' : 'Key'}`
            : `Configure ${isDoor ? 'Door' : 'Key'}`;
        messageRow.hidden = !isDoor;
        messageInput.value = isDoor
            ? String(existingTile?.data?.message ?? '')
            : '';

        const updateMessagePlaceholder = () => {
            const label = keyTypeSelect.value[0].toUpperCase() + keyTypeSelect.value.slice(1);
            messageInput.placeholder = `This door needs a ${label} key.`;
        };
        updateMessagePlaceholder();

        const saveConfiguration = () => {
            const selectedType = normalizeKeyType(keyTypeSelect.value);
            const message = messageInput.value.trim();

            if (isDoor) {
                currentDoorKeyType = selectedType;
            } else {
                currentKeyType = selectedType;
            }

            if (existingTile) {
                const updatedTile = deepCopyTile(existingTile);
                updatedTile.data = {
                    ...(updatedTile.data || {}),
                    keyType: selectedType,
                };
                if (isDoor) updatedTile.data.message = message;
                setTile(tileKey, updatedTile);
            } else {
                type = tileType;
                placeSprite(tileKey, currentSprite, tileType, true, {
                    keyType: selectedType,
                    ...(isDoor ? { message } : {}),
                });
            }

            drawBoard();
            updateToolbar();
            closePopup();
        };

        confirmButton.textContent = existingTile ? 'Save' : `Place ${isDoor ? 'Door' : 'Key'}`;
        confirmButton.onclick = saveConfiguration;
        cancelButton.onclick = () => closePopup();
        closeButton.onclick = () => closePopup();
        keyTypeSelect.onchange = updateMessagePlaceholder;

        openPopup('keyDoorConfig');
        addPopupOutsideClickHandler();
        container.onkeydown = (event) => {
            if (!popup.active || popup.type !== 'keyDoorConfig') {
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                closePopup();
            } else if (event.key === 'Enter' && event.target !== messageInput) {
                event.preventDefault();
                saveConfiguration();
            }
        };
        keyTypeSelect.focus();
    }

    const quickMenuPopups = new Set(['extraTerrain', 'extraItems', 'extraCreatures']);
    const editorModalPopups = new Set([
        'spriteContainer', 'paletteContainer', 'editorContainer', 'keyDoorConfig', 'animationEditor'
    ]);

    const popupHandlers = {
        extraItems: {
            p: (tileKey) => {
                type = 'passage'; // Set type to passage
                placeSprite(tileKey, currentSprite, 'passage'); // Place sprite
                closePopup();
            },
            c: (tileKey) => {
                type = 'coin'; // Set type to coin
                placeSprite(tileKey, currentSprite, 'coin'); // Place sprite
                closePopup();
            },
            a: (tileKey) => {
                type = 'ammo'; // Set type to ammo
                placeSprite(tileKey, currentSprite, 'ammo'); // Place sprite
                closePopup();
            },
            k: (tileKey) => {
                configureKeyDoor(tileKey, 'key');
            },
            d: (tileKey) => {
                configureKeyDoor(tileKey, 'door');
            },
            i: (tileKey) => {
                placeSprite(tileKey, currentSprite, 'sign'); // Place sprite
                closePopup();
                if (placedSprites[tileKey]) openObjectEditor('object', '', tileKey);
            }
        },
        extraTerrain: {
            w: (tileKey) => {
                type = 'wall'; // Set type to wall
                placeSprite(tileKey, currentSprite, 'wall'); // Place sprite
                closePopup();
            },
            s: (tileKey) => {
                type = 'step'; // Set type to step tile
                placeSprite(tileKey, currentSprite, 'step'); // Place sprite
                closePopup();
            },
            b: (tileKey) => {
                type = 'break'; // Set type to break tile
                placeSprite(tileKey, currentSprite, 'break'); // Place sprite
                closePopup();
            },
            p: (tileKey) => {
                type = 'push'; // Set type to push tile
                placeSprite(tileKey, currentSprite, 'push'); // Place sprite    
                closePopup();
            },
            a: (tileKey) => {
                type = 'animation'; // Set type to animation tile
                placeSprite(tileKey, currentSprite, 'animation');
                closePopup();
            },
            i: (tileKey) => {
                type = 'invisible'; // Set type to invisible tile
                placeSprite(tileKey, currentSprite, 'invisible'); // Place sprite
                closePopup();
            },
            e: (tileKey) => {
                type = 'empty'; // Set type to empty (eraser)
                closePopup();
            }
        },
        extraCreatures: {
            // Add key handlers for extraCreatures here
        },
    };

    function triggerPopupSelection(popupId, key) {
        if (!popupId || !key) return;
        const handlers = popupHandlers[popupId];
        if (!handlers) return;
        const handler = handlers[key];
        if (!handler) return;
        const tileKey = `${currentLayer},${cursorX},${cursorY}`;
        handler(tileKey);
        updateToolbar();
    }

    function attachPopupClickHandlers(popupId) {
        const container = document.getElementById(popupId);
        if (!container) return;
        const handlers = popupHandlers[popupId];
        if (!handlers) return;

        const interactiveElements = [];
        container.querySelectorAll('li').forEach((item) => {
            const keySpan = item.querySelector('span');
            const derivedKey = (item.dataset.popupKey || (keySpan ? keySpan.textContent : '')).trim().toLowerCase();
            if (!derivedKey || !handlers[derivedKey]) return;
            item.dataset.popupKey = derivedKey;
            interactiveElements.push(item);

            const description = item.nextElementSibling;
            if (description && description.classList.contains('fieldText')) {
                description.dataset.popupKey = derivedKey;
                interactiveElements.push(description);
            }
        });

        interactiveElements.forEach((element) => {
            element.classList.add('popupOption');
            element.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                triggerPopupSelection(popupId, element.dataset.popupKey);
            });
        });
    }

    function initializeQuickMenuInteractions() {
        quickMenuPopups.forEach((popupId) => attachPopupClickHandlers(popupId));
    }

    initializeQuickMenuInteractions();

    function removePopupOutsideClickHandler() {
        if (!popupOutsideClickHandler) return;
        document.removeEventListener('mousedown', popupOutsideClickHandler);
        popupOutsideClickHandler = null;
    }

    function addPopupOutsideClickHandler() {
        removePopupOutsideClickHandler();
        popupOutsideClickHandler = (event) => {
            if (!popup.active || !popup.type) return;
            const activePopup = document.getElementById(popup.type);
            if (!activePopup || activePopup.contains(event.target)) return;
            closePopup();
        };
        document.addEventListener('mousedown', popupOutsideClickHandler);
    }

    function removePopupKeydownHandler() {
        if (!popupKeydownHandler) return;
        document.removeEventListener('keydown', popupKeydownHandler);
        popupKeydownHandler = null;
    }

    function addPopupKeydownHandler(handler) {
        removePopupKeydownHandler();
        popupKeydownHandler = handler;
        document.addEventListener('keydown', popupKeydownHandler);
    }

    function closePopup() {
        if (!popup.type) return; // If no popup type is active, do nothing

        if (typeof popupCloseCallback === 'function') {
            try {
                popupCloseCallback();
            } catch (err) {
                console.error('Popup close callback error:', err);
            }
            popupCloseCallback = null;
        }

        // Hide the currently active popup
        const activePopup = document.getElementById(popup.type);
        if (activePopup) {
            activePopup.style.display = 'none';
        }

        // Reset popup state
        popup.active = false;
        popup.type = null;

        // Hide the overlay
        overlay.style.display = 'none';
        removePopupOutsideClickHandler();
        removePopupKeydownHandler();

        // Refocus the canvas
        canvas.focus();
    }

    function openPopup(popupId) {
        if (!popupId) return;
        if (popup.active) {
            closePopup();
        }

        const popupElement = document.getElementById(popupId);
        if (!popupElement) return;

        popup.active = true;
        popup.type = popupId;
        overlay.style.display = 'block';
        popupElement.style.display = 'flex';
    }

    function togglePopup(popupId) {
        if (!popupId) return;
        if (popup.active && popup.type === popupId) {
            closePopup();
            return;
        }
        openPopup(popupId);
    }

    document.addEventListener('keydown', (event) => {
        if (!popup.active) return;
        if (!quickMenuPopups.has(popup.type)) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closePopup();
        }
    });

    // ######################################
    // KEYBOARD HANDLING FUNCTIONS
    // ######################################

    // Key mapping (now using key names instead of key codes)
    let util = { Tab: "tab", Enter: "enter", Shift: "shift", Alt: "alt", Escape: "esc", PageUp: "rePag", PageDown: "avPag", End: "end", Home: "home", ArrowLeft: "left", ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", F1: "F1", F2: "F2", F3: "F3", F4: "F4", F5: "F5", F6: "F6", F7: "F7", F8: "F8", F9: "F9", F10: "F10", F11: "F11", F12: "F12" };
    let enterPressed = false; // Lock variable

    function handleKeyboard(event) {
        const tileKey = `${currentLayer},${cursorX},${cursorY}`;
        //console.log(event.key);

        var keycode = event.code; // Use event.code
        if (util[keycode]) {
            event.preventDefault();
        }
        if (popup.active && editorModalPopups.has(popup.type)) return;

        if (!popup.active) { // use different key events for popups like the board selector

            if (!event.ctrlKey && !event.metaKey) {
                switch (event.key) {

                    case 'ArrowUp':
                        if (cursorY > 0) cursorY -= 1;          // Move up
                        break;
                    case 'ArrowDown':
                        if (cursorY < tilesY - 1) cursorY += 1; // Move down
                        break;
                    case 'ArrowLeft':
                        if (cursorX > 0) cursorX -= 1;          // Move left
                        break;
                    case 'ArrowRight':
                        if (cursorX < tilesX - 1) cursorX += 1; // Move right
                        break;
                    case ' ':
                        if (mouse.mode === 'draw') {
                            if (placedSprites[tileKey] || type === 'empty') {
                                removeSprite(tileKey);
                            } else {
                                placeSprite(tileKey, currentSprite, type); // Place sprite
                            }
                        }
                        else if (mouse.mode === 'darken') {
                            if (type === 'empty') break; // Don't darken if no tile type is selected
                            if (placedSprites[tileKey]) {
                                const updatedTile = deepCopyTile(placedSprites[tileKey]);
                                const factor = -colorIntensity / 100;
                                updatedTile.color = [
                                    adjustColor(updatedTile.color[0], factor),
                                    adjustColor(updatedTile.color[1], factor)
                                ];
                                setTile(tileKey, updatedTile);
                            }
                        } else if (mouse.mode === 'lighten') {
                            if (type === 'empty') break; // Don't lighten if no tile type is selected
                            if (placedSprites[tileKey]) {
                                const updatedTile = deepCopyTile(placedSprites[tileKey]);
                                const factor = colorIntensity / 100;
                                updatedTile.color = [
                                    adjustColor(updatedTile.color[0], factor),
                                    adjustColor(updatedTile.color[1], factor)
                                ];
                                setTile(tileKey, updatedTile);
                            }
                        } else if (mouse.mode === 'fill') {
                            // Shift = fill ALL tiles on the layer with the same sprite (non-contiguous)
                            const fillAllMatching = event.shiftKey;

                            // Perform Flood Fill
                            beginHistoryTransaction();
                            try {
                                floodFill(cursorX, cursorY, {
                                    sprite: currentSprite,
                                    color: colors,
                                    type: type,
                                    data: getObjectData()
                                }, fillAllMatching);
                                commitHistoryTransaction();
                            } catch (err) {
                                console.error('Flood fill failed:', err);
                                cancelHistoryTransaction();
                            }
                            mouse.mode = 'draw'; // Switch back to draw mode after filling
                        }
                        event.preventDefault();
                        break;
                    case 'Enter': // to grab sprite or modify tile
                        grabSprite(tileKey);
                        if (placedSprites[tileKey]) {
                            if (placedSprites[tileKey].type === 'sign') {
                                enterPressed = true;
                                openObjectEditor('text', placedSprites[tileKey].data.script, tileKey);
                                return;
                                //placedSprites[tileKey].data.text = getObjectData(tileKey);
                            }
                            if (placedSprites[tileKey].type === 'object') {
                                enterPressed = true;
                                openObjectEditor('object', placedSprites[tileKey].data.script, tileKey);
                                return;
                                //placedSprites[tileKey].data.script = getObjectData(tileKey);
                            }
                            if (placedSprites[tileKey].type === 'passage') { // need to set passage ID
                                boardSelect(true, tileKey, placedSprites[tileKey].data.board); // open board selector for selecting board ID Only (true)
                                console.log('passage board: ', placedSprites[tileKey].data.board);
                            }
                            if (placedSprites[tileKey].type === 'coin' || placedSprites[tileKey].type === 'ammo') {

                                if (!placedSprites[tileKey].data) {
                                    placedSprites[tileKey].data = {}; // Initialize the data object if it doesn't exist
                                }
                                placedSprites[tileKey].data.value = placedSprites[tileKey].data.value || 1; // Set default amount if not set

                                selectAmount('Enter quantity:', placedSprites[tileKey].data.value, tileKey); // open item selector for selecting amount of items
                                console.log('item amount: ', placedSprites[tileKey].data.value);
                            }
                            if (placedSprites[tileKey].type === 'key' || placedSprites[tileKey].type === 'door') {
                                configureKeyDoor(tileKey, placedSprites[tileKey].type, placedSprites[tileKey]);
                            }
                            if (placedSprites[tileKey].type === 'push') {
                                selectPushType(placedSprites[tileKey].data.pushType || 'ANY', tileKey); // open push type selector for selecting push type
                                console.log('push type: ', placedSprites[tileKey].data.pushType);
                            }
                            console.log('grabbed:, ', placedSprites[tileKey]);
                            enterPressed = true; // Lock it
                        }
                        if (event.repeat) { return }
                        break;
                    case 'Tab': // Paint Mode
                        if (mouse.mode === 'paint') mouse.mode = 'draw';
                        else mouse.mode = 'paint';
                        console.log('paint mode');
                        break;
                    case 'PageUp': // quickly switch boards (previous)
                        {
                            const currentIndex = boardList.findIndex(item => item[0] === currentBoard);
                            const previousIndex = (currentIndex - 1 + boardList.length) % boardList.length;
                            currentBoard = boardList[previousIndex][0];
                            placedSprites = world[currentBoard];
                            findPlayerSprite();
                            updateToolbar();
                            drawBoard();
                            console.log('Switched to previous board:', currentBoard);
                            showStatusMessage('Switched to previous board: ' + currentBoard);
                        }
                        break;
                    case 'PageDown': // quickly switch boards (next)
                        {
                            const currentIndex = boardList.findIndex(item => item[0] === currentBoard);
                            const nextIndex = (currentIndex + 1) % boardList.length;
                            currentBoard = boardList[nextIndex][0];
                            placedSprites = world[currentBoard];
                            findPlayerSprite();
                            updateToolbar();
                            drawBoard();
                            console.log('Switched to next board:', currentBoard);
                            showStatusMessage('Switched to next board: ' + currentBoard);
                        }
                        break;
                    case 'Insert':
                        // nothing here yet
                        console.log('placed sprites: ', placedSprites);
                        if (event.repeat) { return }
                        break;
                    case 'Delete': // delete all sprites in current layer
                        if (confirm('Are you sure you want to delete all sprites in this layer?')) {
                            for (let key in placedSprites) {
                                const [layer] = key.split(',').map(Number); // Extract layer from key
                                if (layer === currentLayer) {
                                    removeSprite(key);
                                }
                            }
                            showStatusMessage('All sprites in layer ' + currentLayer + ' deleted');
                            drawBoard();
                        }
                        break;
                    case 'backspace': // delete sprite on cursor and set type to 'empty'
                        if (placedSprites[tileKey]) {
                            removeSprite(tileKey);
                            type = 'empty';
                            showStatusMessage('Sprite removed');
                            drawBoard();
                        }
                        break;
                    case 'F1': //save world
                        saveLtz(getSpriteSheet(), boardList, world, worldSaveData.worldSettings, worldSaveData.boardSettings, worldSaveData.worldSettings.filename || 'world'); // save as .ltz
                        if (event.repeat) { return }
                        break;
                    case 'F3': //load world
                        loadLtz(handleLoadedWorld); // load .ltz file
                        if (event.repeat) { return }
                        break;
                    case 'F9': // extra terrain tiles
                        togglePopup('extraTerrain');
                        if (event.repeat) { return }
                        break;
                    case 'F10': // extra item tiles
                        togglePopup('extraItems');
                        if (event.repeat) { return }
                        break;
                }

                switch (event.key.toLowerCase()) {
                    case 'e':
                        openSpriteEditor();
                        if (event.repeat) { return }
                        break;
                    case 'c':
                        if (event.repeat) return;
                        openPalette();
                        return;
                    case 'x':
                        // Swap light and dark colors
                        colors = toolbarSwapColor();
                        updateColor(colors);
                        updateToolbar();
                        drawBoard();
                        if (event.repeat) { return }
                        break;
                    case 'a':
                        // open the animation editor
                        openAnimationEditor();
                        if (event.repeat) { return }
                        break;
                    case '=':
                        if (currentSprite < tileSetLength) currentSprite += 1; // iterate through sprite sheet
                        console.log('current sprite: ' + currentSprite);
                        updateSpriteData(currentSprite); // update sprite data from sprite-editor.js
                        break;
                    case '-':
                        if (currentSprite > 1) currentSprite -= 1;
                        console.log('current sprite: ' + currentSprite);
                        updateSpriteData(currentSprite); // update sprite data from sprite-editor.js
                        break;
                    case '+':
                        loadSpriteSheetDialog((spriteSheet) => {
                            replaceSpriteSheet(spriteSheet); // Update the in-memory spritesheet
                            drawBoard(); // Redraw to reflect new sprites
                            console.log('Spritesheet loaded!');
                        });
                        break;
                    case 'v':
                        // open the sprite sheet selector here
                        spriteSelect(); // Open sprite sheet selector from sprite-sheet.js
                        if (event.repeat) { return }
                        break;
                    case 'b':
                        // open the board selector here
                        boardSelect();
                        break;
                    case '.':
                        placeSprite(tileKey, currentSprite, 'sign'); // Place sprite
                        if (placedSprites[tileKey]) {
                            openObjectEditor('object', '', tileKey);
                            return;
                        }
                        if (event.repeat) { return }
                        break;
                    case 'o':
                        event.preventDefault();
                        placeSprite(tileKey, currentSprite, 'object'); // Place sprite
                        if (placedSprites[tileKey]) {
                            grabSprite(tileKey);
                            openObjectEditor('object', '', tileKey);
                            return;
                        }
                        grabSprite(tileKey);
                        if (event.repeat) { return }
                        break;
                    case '1':
                        currentLayer = 1; // change layer for placing sprites
                        if (event.repeat) { return }
                        break;
                    case '2':
                        currentLayer = 2;
                        if (event.repeat) { return }
                        break;
                    case '3':
                        currentLayer = 3;
                        if (event.repeat) { return }
                        break;
                    case 'h': // for hiding or showing layers
                        if (hiddenLayers.has(currentLayer)) {
                            //showLayer(currentLayer);
                            hiddenLayers.delete(currentLayer);
                            console.log('showing layer: ', currentLayer);
                        }
                        else {
                            //hideLayer(currentLayer);
                            hiddenLayers.add(currentLayer);
                            console.log('hiding layer: ', currentLayer);
                        }
                        updateLayers(currentLayer);
                        if (event.repeat) { return }
                        drawBoard();
                        updateToolbar();
                        return;
                    case 's': // Save board & sprite sheet
                        saveCombinedData(getSpriteSheet(), placedSprites); // save board and sprite sheet from file.js and sprite-sheet.js
                        showStatusMessage('Board and Sprite Sheet saved');
                        break;
                    case 'l': // load board & sprite sheet
                        loadCombinedData(handleLoadedBoard); // load board and sprite sheet from file.js
                        showStatusMessage('Board and Sprite Sheet loaded');
                        break;
                    case 'i': // open board info popup
                        boardInfo();
                        break;
                    case 'r': // reset board
                        if (confirm('Are you sure you want reset board?')) {
                            const existingKeys = Object.keys(placedSprites);
                            beginHistoryTransaction();
                            try {
                                // Remove everything on the board
                                existingKeys.forEach(key => setTile(key, null));

                                // Recreate the player sprite and log it in history
                                const playerKey = `${player.layer},${player.x},${player.y}`;
                                const playerPayload = {
                                    sprite: 1,
                                    image: getSpriteImage(),
                                    color: [[0, 0, 255, .5], [255, 255, 255, 1]],
                                    type: 'player',
                                    direction: 'down',
                                    layer: player.layer,
                                    oldKey: playerKey,
                                };
                                setTile(playerKey, playerPayload);

                                // Update world reference after reset
                                world[currentBoard] = placedSprites;

                                console.log('Board reset');
                            } finally {
                                commitHistoryTransaction();
                            }

                            showStatusMessage("Board's been reset");
                            drawBoard(); // Redraw the board
                        } else {
                            console.log('Board not reset');
                        }
                        break;
                    case 'f': // flood fill
                        mouse.mode = 'fill';
                        console.log('flood fill mode');
                        break;
                    case 'd': // draw mode
                        mouse.mode = 'draw';
                        console.log('draw mode');
                        break;
                    case '/': // lighten brush mode
                        mouse.mode = 'lighten';
                        console.log('lighten mode');
                        break;
                    case '*': // darken brush mode
                        mouse.mode = 'darken';
                        console.log('darken mode');
                        break;
                    case '[':
                        if (colorIntensity > 1) {
                            colorIntensity--;
                            console.log('Color intensity:', colorIntensity);
                            showIntensityTooltip();
                        }
                        break;
                    case ']':
                        if (colorIntensity < 50) {
                            colorIntensity++;
                            console.log('Color intensity:', colorIntensity);
                            showIntensityTooltip();
                        }
                        break;
                    case 'z':
                        // move player sprite to new location
                        if (currentBoard !== 1) { // no player on title screen
                            const playerKey = `${player.layer},${player.x},${player.y}`;
                            placedSprites[`${currentLayer},${cursorX},${cursorY}`] = {
                                sprite: 1,
                                image: getSpriteImage(),
                                color: [[0, 0, 255, .5], [255, 255, 255, 1]],
                                type: 'player',
                                direction: 'down',
                                layer: currentLayer,
                            };
                            [player.oldLayer, player.oldX, player.oldY] = [player.layer, player.x, player.y]; // save old location
                            [player.layer, player.x, player.y] = [currentLayer, cursorX, cursorY]; // move player to new location
                            delete placedSprites[playerKey]; // remove player sprite from old location
                            DrawSingleTile(player.oldX, player.oldY);
                        }
                        break;

                }
            }

            if (event.ctrlKey || event.metaKey) {
                // Handle key combinations for both Windows/Linux (Ctrl) and Mac (Cmd)
                key.ctrl = true;

                // Ctrl/Cmd + Enter: grab color only (similar to Ctrl + right-click)
                //if (event.key === 'Enter') {

                //}

                switch (event.key) { // Chck for ctrl + key for function keys
                    case 'Enter':
                        grabSprite(tileKey);
                        if (event.repeat) { return }
                        event.preventDefault();
                        return;
                    case 'ArrowUp':
                        event.preventDefault();
                        nudgeBoard('up');
                        return;
                    case 'ArrowDown':
                        event.preventDefault();
                        nudgeBoard('down');
                        return;
                    case 'ArrowLeft':
                        event.preventDefault();
                        nudgeBoard('left');
                        return;
                    case 'ArrowRight':
                        event.preventDefault();
                        nudgeBoard('right');
                        return;
                }

                switch (event.key.toLowerCase()) { // Check for ctrl + key
                    case 'z':
                        if (event.shiftKey) {
                            redoAction();
                            showStatusMessage('Redo');
                        } else {
                            undoAction();
                            showStatusMessage('Undo');
                        }
                        if (event.repeat) { return }
                        return;
                    case 'y':
                        redoAction();
                        showStatusMessage('Redo');
                        if (event.repeat) { return }
                        return;
                    case 'b': // Load Board (planned)

                    case 'n': // Save Board (planned)

                    case ',': // save sprite sheet only
                        //saveSpriteSheet(getSpriteSheet()); // UPDATE (not added yet)
                        showStatusMessage('Sprite sheet saved');
                        if (event.repeat) { return }
                        break;
                    case '/': // load sprite sheet only

                        //loadSpriteSheet(handleLoadedSpriteSheet); // UPDATE
                        loadSpriteSheetDialog((spriteSheet) => {
                            replaceSpriteSheet(spriteSheet);
                            drawBoard(); // Redraw to reflect new sprites
                            console.log('Spritesheet loaded!');
                        });
                        showStatusMessage('Sprite sheet loaded');
                        if (event.repeat) { return }
                        break;
                    case 'm': // open audio importer popup
                        audioImporter();
                        if (event.repeat) { return }
                        break;
                    case 'r': // reset current layer
                        if (confirm('Are you sure you want reset this layer?')) {
                            beginHistoryTransaction();
                            try {
                                for (let key in placedSprites) {
                                    const [layer] = key.split(',').map(Number); // Extract layer from key
                                    if (layer === currentLayer) {
                                        removeSprite(key);
                                    }
                                }
                            } finally {
                                commitHistoryTransaction();
                            }
                        }
                        showStatusMessage(`Layer ${currentLayer} reset`);
                        if (event.repeat) { return }
                        break;
                    case 'c': // copy board to clipboard
                        navigator.clipboard.writeText(JSON.stringify(placedSprites))
                            .then(() => console.log('Board copied to clipboard'))
                            .catch(err => console.error('Copy failed:', err));
                        showStatusMessage('Board copied to clipboard');
                        if (event.repeat) { return }
                        break;
                    case 'v': // paste board from clipboard
                        navigator.clipboard.readText()
                            .then(text => {
                                const data = JSON.parse(text);
                                if (data && typeof data === 'object') {
                                    placedSprites = data;
                                    world[currentBoard] = placedSprites;
                                    drawBoard();
                                    updateToolbar();
                                    clearHistory();
                                    
                                    console.log('Board pasted from clipboard');
                                }
                            })
                            .catch(err => console.error('Paste failed:', err));
                        showStatusMessage('Board pasted from clipboard');
                        if (event.repeat) { return }
                        break;
                    case 'p': // Take screenshot of canvas and save as PNG
                        const link = document.createElement('a');
                        link.download = 'screenshot.png';
                        link.href = canvas.toDataURL('image/png');
                        link.click();
                        showStatusMessage('Screenshot saved as screenshot.png');
                        link.remove(); // Clean up the link element
                        event.preventDefault(); // Prevent default action (if any)
                        if (event.repeat) { return }
                        break;
                    case 'j': // Test the sprite and color picker
                        event.preventDefault();
                        if (event.repeat) return;
                        openSpritePicker({
                            initialSprite: currentSprite,
                            initialColors: colors,
                            showColorControls: true
                        }).then(selection => {
                            if (selection) console.log('Sprite picker selection:', selection);
                        });
                        return;
                }
            }
        } // end of popup check

        if (popup.active) {
            if ((event.key === 'Escape' || event.key === 'Enter') && !enterPressed) {
                closePopup();
                return;
            }
            const handlers = popupHandlers[popup.type];
            if (handlers && handlers[event.key.toLowerCase()]) {
                handlers[event.key.toLowerCase()](tileKey); // Call the appropriate handler
                if (event.repeat) return;
            }
        }
        if (popup.active && editorModalPopups.has(popup.type)) return;

        /*if (mouse.mode === 'paint') {
            if (placedSprites[tileKey] && placedSprites[tileKey].type === 'player');
            else placeSprite(tileKey, currentSprite, type); // Place sprite
        }*/

        if (mouse.mode === 'paint') {
            const tileKey = `${currentLayer},${cursorX},${cursorY}`;

            // Skip the player tile regardless
            if (!(placedSprites[tileKey] && placedSprites[tileKey].type === 'player')) {
                if (type === 'empty') {
                    removeSprite(tileKey); // Eraser mode: delete tile
                } else {
                    placeSprite(tileKey, currentSprite, type);
                }
            }
        }

        DrawSingleTile(cursorX, cursorY); // Draw the tile at the cursor position
        [mouse.oldX, mouse.oldY] = [cursorX, cursorY];
        updateToolbar();
    }

    // ######################################
    // MAIN EVENT LISTENERS
    // ######################################

    function addMainEvents() {
        // Handle events for mouse
        canvas.addEventListener('mousedown', handleClick);
        canvas.addEventListener('mouseup', () => { mouse.down = false; });
        canvas.addEventListener('mousemove', handleMouseMove);
        canvas.addEventListener('mouseleave', () => { mouse.down = false; });
        //canvas.addEventListener("mouseenter", () => { mouse.down = true; });

        // handles keypress
        canvas.addEventListener('keydown', handleKeyboard);
        canvas.addEventListener('keyup', (event) => {
            Object.assign(key, { ctrl: false, shift: false, alt: false });

            if (event.key === 'Enter') {
                enterPressed = false; // Unlock when Enter is released
            }
        });
        colors = currentColors;
        updateToolbar();
        drawBoard(); // Draw function for entire board
        canvas.focus();
    }

    editorToolbar.onclick = () => {
        colors = currentColors;
    }
    editorToolbar.onmouseup = () => {
        canvas.focus();
    }

    overlay.addEventListener('mousedown', function (event) {
        if (popup.active) {
            event.preventDefault();
            closePopup();
        }
    });

    window.addEventListener('beforeunload', (event) => {
        // 1. Check your state (e.g., whether the user has unsaved changes)
        const hasUnsavedChanges = true;

        if (hasUnsavedChanges) {
            // 2. Prevent the default browser action
            event.preventDefault();

            // 3. Included for legacy browser support (Chrome/Firefox/Safari require event.returnValue)
            event.returnValue = '';
        }
    });

    // Initial board setup
    addMainEvents();
    createWorldFromBoards(); // Create the world object from the board list
    createPlayer();
    addBoardToWorld(); // Add the current board to the world object
    world[currentBoard] = placedSprites; // Initialize the current board in the world object
    updateToolbar();
    drawBoard();
    clearHistory();
});