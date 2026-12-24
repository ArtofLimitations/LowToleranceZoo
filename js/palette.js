import Picker from './modules/vanilla-picker.js';
//import { updateSpriteColor } from './sprite.js';

const container = document.getElementById('paletteContainer');
let onRequestClose = null;

const recentLength = 5;
let dark = [0, 0, 0, 1];
let light = [255, 255, 255, 1];
let colorDark = document.getElementById('colorDark');
let colorLight = document.getElementById('colorLight');
let recentColors = [];
let pickerDark = new Picker({ parent: colorDark, alpha: false, color: dark });
let pickerLight = new Picker({ parent: colorLight, alpha: false, color: light });
const presetSelect = document.getElementById('presetPaletteSelect');
const presetImage = document.getElementById('presetPaletteImage');
const presetStatus = document.getElementById('presetPaletteStatus');
let eyeDropperActive = false;
let presetImageCanvas = null;
let presetImageCanvasSource = '';

export const PALETTE_RGBA = {
    // Classic 16 VGA / DOS colors
    // --- REDS & BROWNS ---
    dosRed: "rgba(170, 0, 0, 1)",
    dosLightRed: "rgba(255, 85, 85, 1)",

    // --- ORANGES & YELLOWS ---
    dosBrown: "rgba(170, 85, 0, 1)",
    dosYellow: "rgba(255, 255, 85, 1)",

    // --- GREENS ---
    dosLightGreen: "rgba(85, 255, 85, 1)",
    dosGreen: "rgba(0, 170, 0, 1)",

    // --- CYANS & TEALS ---
    dosCyan: "rgba(0, 170, 170, 1)",
    dosLightCyan: "rgba(85, 255, 255, 1)",

    // --- BLUES ---
    dosBlue: "rgba(0, 0, 170, 1)",
    dosLightBlue: "rgba(85, 85, 255, 1)",

    // --- PURPLES & MAGENTAS ---
    dosMagenta: "rgba(170, 0, 170, 1)",
    dosLightMagenta: "rgba(255, 85, 255, 1)",

    // --- GRAYS & NEUTRALS ---
    white: "rgba(255, 255, 255, 1)",
    dosLightGray: "rgba(170, 170, 170, 1)",
    dosDarkGray: "rgba(85, 85, 85, 1)",
    black: "rgba(0, 0, 0, 1)",
};

export let currentColors = [[0, 0, 0, 1], [255, 255, 255, 1]];

export function getRecentColors() {
    return recentColors.map(([rgba]) => rgba.slice());
}

async function loadPresetImages() {
    try {
        const manifestUrl = new URL('../assets/presets/index.json', import.meta.url);
        const response = await fetch(manifestUrl, { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`Failed to load preset image list: ${response.status} ${response.statusText}`);
        }

        const files = await response.json();
        if (!Array.isArray(files)) {
            throw new Error('Preset image list must be a JSON array.');
        }

        presetSelect.replaceChildren();
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = files.length ? 'Select an image...' : 'No preset images found';
        presetSelect.appendChild(placeholder);

        for (const file of files) {
            if (typeof file !== 'string' || !/^[\w.-]+\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(file) || file.includes('..')) {
                console.warn('Skipping invalid preset image entry:', file);
                continue;
            }

            const option = document.createElement('option');
            option.value = file;
            option.textContent = file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
            presetSelect.appendChild(option);
        }

        presetSelect.addEventListener('change', () => {
            const file = presetSelect.value;
            presetImage.hidden = !file;
            presetImage.alt = file ? `Color preset: ${file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')}` : '';
            presetImageCanvas = null;
            presetImageCanvasSource = '';
            if (file) {
                const imageUrl = new URL(`../assets/presets/${encodeURIComponent(file)}`, import.meta.url);
                presetImage.src = imageUrl.href;
            } else {
                presetImage.removeAttribute('src');
            }
        });

        if (presetSelect.options.length > 1) {
            presetSelect.selectedIndex = 1;
            presetSelect.dispatchEvent(new Event('change'));
        }
    } catch (error) {
        console.error('Unable to load preset images:', error);
        presetSelect.replaceChildren();
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'Preset images unavailable';
        presetSelect.appendChild(option);
        presetStatus.textContent = 'Could not load preset images. Check the preset image manifest and reload.';
    }
}

function applyPresetColor(targetColor, hex) {
    const color = [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
        1
    ];
    updateColor(targetColor === 'dark' ? [color, light] : [dark, color]);
    presetStatus.textContent = `${targetColor === 'dark' ? 'Dark' : 'Light'} color set to ${hex}.`;
}

function samplePresetImageColor(event, targetColor) {
    if (!presetImage.complete || !presetImage.naturalWidth || !presetImage.naturalHeight) {
        presetStatus.textContent = 'The preset image is not ready to sample.';
        return;
    }

    try {
        const source = presetImage.currentSrc || presetImage.src;
        if (!presetImageCanvas || presetImageCanvasSource !== source) {
            presetImageCanvas = document.createElement('canvas');
            presetImageCanvas.width = presetImage.naturalWidth;
            presetImageCanvas.height = presetImage.naturalHeight;
            const context = presetImageCanvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('Could not create a canvas context for color sampling.');
            context.drawImage(presetImage, 0, 0);
            presetImageCanvasSource = source;
        }

        const rect = presetImage.getBoundingClientRect();
        const styles = getComputedStyle(presetImage);
        const borderLeft = parseFloat(styles.borderLeftWidth) || 0;
        const borderTop = parseFloat(styles.borderTopWidth) || 0;
        const contentLeft = rect.left + borderLeft;
        const contentTop = rect.top + borderTop;
        const contentWidth = presetImage.clientWidth;
        const contentHeight = presetImage.clientHeight;
        const scale = Math.min(
            contentWidth / presetImage.naturalWidth,
            contentHeight / presetImage.naturalHeight
        );
        const renderedWidth = presetImage.naturalWidth * scale;
        const renderedHeight = presetImage.naturalHeight * scale;
        const imageLeft = contentLeft + (contentWidth - renderedWidth) / 2;
        const imageTop = contentTop + (contentHeight - renderedHeight) / 2;
        const imageX = Math.floor((event.clientX - imageLeft) / scale);
        const imageY = Math.floor((event.clientY - imageTop) / scale);

        if (imageX < 0 || imageY < 0 ||
            imageX >= presetImage.naturalWidth || imageY >= presetImage.naturalHeight) {
            presetStatus.textContent = 'Click within the visible image to sample a color.';
            return;
        }

        const context = presetImageCanvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Could not read the preset image color.');
        const [red, green, blue] = context.getImageData(imageX, imageY, 1, 1).data;
        const hex = `#${[red, green, blue]
            .map(value => value.toString(16).padStart(2, '0'))
            .join('')}`;
        applyPresetColor(targetColor, hex);
    } catch (error) {
        console.error('Unable to sample a color from the preset image:', error);
        presetStatus.textContent = 'Could not sample this image. Try another preset.';
    }
}

function handlePresetImagePointerDown(event) {
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();

    if (!window.EyeDropper) {
        samplePresetImageColor(event, event.button === 0 ? 'dark' : 'light');
        return;
    }
    if (eyeDropperActive) return;

    const targetColor = event.button === 0 ? 'dark' : 'light';
    const eyeDropper = new EyeDropper();
    eyeDropperActive = true;
    eyeDropper.open().then(result => {
        applyPresetColor(targetColor, result.sRGBHex);
    }).catch(error => {
        if (error.name === 'AbortError') {
            presetStatus.textContent = 'Color selection cancelled.';
            return;
        }
        console.error('Unable to sample a color:', error);
        presetStatus.textContent = 'Could not open the color picker.';
    }).finally(() => {
        eyeDropperActive = false;
    });
}

presetImage.addEventListener('pointerdown', handlePresetImagePointerDown);
presetImage.addEventListener('contextmenu', event => event.preventDefault());
presetImage.addEventListener('error', () => {
    const file = presetSelect.value;
    console.error(`Unable to load preset image: ${file}`);
    presetStatus.textContent = `Unable to load preset image: ${file}`;
});
loadPresetImages();

export function updateColor(color) {
    dark = color[0];
    colorDark.style.background = `rgba(${dark})`;
    pickerDark.setColor(color[0], true);
    light = color[1];
    colorLight.style.background = `rgba(${light})`;
    pickerLight.setColor(color[1], true);
    currentColors = [dark, light];
}

pickerDark.onOpen = function (color) {
}

pickerDark.onChange = function (color) {
    colorDark.style.background = color.rgbaString;
    dark = color.rgba;
};

pickerDark.onClose = function (color) {
    recentColors.unshift([color.rgba, color.rgbaString]);
    if (recentColors.length > recentLength) recentColors.length = recentLength;
    updateRecentColors();
}

pickerLight.onChange = function (color) {
    colorLight.style.background = color.rgbaString;
    light = color.rgba;
};

pickerLight.onClose = function (color) {
    recentColors.unshift([color.rgba, color.rgbaString]);
    if (recentColors.length > recentLength) recentColors.length = recentLength;
    updateRecentColors();
}

function updateRecentColors() {
    for (let index = 0; index < recentColors.length; index++) {
        const element = recentColors[index][1];
        let recent = document.getElementById(`color${index + 1}`);
        recent.style.background = element;
    }
}

function handleRecentMouseDown(event) {
    const id = event.currentTarget.id; // e.g., "color1"
    const index = Number(id.replace('color', '')) - 1;
    if (index < 0 || index >= recentColors.length) return;

    const [rgbaArray, rgbaString] = recentColors[index];

    if (event.button === 0) { // left click assigns dark
        dark = rgbaArray;
        colorDark.style.background = rgbaString;
    } else if (event.button === 2) { // right click assigns light
        light = rgbaArray;
        colorLight.style.background = rgbaString;
    } else {
        return;
    }

    currentColors = [dark, light];
    updateColor(currentColors);
}

function addRecentColorHandlers() {
    for (let i = 1; i <= recentLength; i++) {
        const el = document.getElementById(`color${i}`);
        if (!el) continue;
        el.addEventListener('contextmenu', (e) => e.preventDefault());
        el.addEventListener('mousedown', handleRecentMouseDown);
    }
}

function removeRecentColorHandlers() {
    for (let i = 1; i <= recentLength; i++) {
        const el = document.getElementById(`color${i}`);
        if (!el) continue;
        el.removeEventListener('mousedown', handleRecentMouseDown);
    }
}

// Dyanamically add clickable color swatches from commonColors that can be picked for light / dark color
// Build swatches efficiently using a DocumentFragment
function addCommonColorsHandler() {
    const container = document.getElementById('commonColorsContainer');
    if (!container) return;

    // Clear existing swatches before rendering new ones
    container.replaceChildren();

    const fragment = document.createDocumentFragment();

    for (const [name, rgba] of Object.entries(PALETTE_RGBA)) {
        const colorDiv = document.createElement('div');
        colorDiv.className = 'commonColor';
        colorDiv.style.backgroundColor = rgba;
        colorDiv.title = name;

        // Store the raw color data directly on the element
        colorDiv.dataset.rgba = rgba;
        colorDiv.dataset.name = name;

        fragment.appendChild(colorDiv);
    }

    // Single DOM insert operation
    container.appendChild(fragment);

    // Attach event delegation listeners ONCE (if not already attached)
    initColorContainerListeners(container);
}

// Single-line container reset
function removeCommonColorsHandler() {
    const container = document.getElementById('commonColorsContainer');
    if (container) {
        container.replaceChildren();
    }
}

// Separate setup for Event Delegation (runs once)
function initColorContainerListeners(container) {
    if (container.dataset.listenersAttached) return;

    // Left Click -> Set Primary / Dark Color
    // Left Click -> Set Primary / Dark Color
    container.addEventListener('click', (e) => {
        const swatch = e.target.closest('.commonColor');
        if (!swatch) return;

        // 1. Extract and convert string to array: [r, g, b, a]
        const dark = parseRgbaString(swatch.dataset.rgba);

        // 2. Update UI (joining array back to rgba format)
        colorDark.style.backgroundColor = `rgba(${dark.join(',')})`;

        // 3. Update state with proper array format
        currentColors = [dark, currentColors[1]];
        updateColor(currentColors);
    });

    // Right Click -> Set Secondary / Light Color
    container.addEventListener('contextmenu', (e) => {
        const swatch = e.target.closest('.commonColor');
        if (!swatch) return;

        e.preventDefault();

        // 1. Extract and convert string to array: [r, g, b, a]
        const light = parseRgbaString(swatch.dataset.rgba);

        // 2. Update UI
        colorLight.style.backgroundColor = `rgba(${light.join(',')})`;

        // 3. Update state with proper array format
        currentColors = [currentColors[0], light];
        updateColor(currentColors);
    });

    // Flag container so listeners aren't re-bound on re-renders
    container.dataset.listenersAttached = 'true';
}

function blendColors(color1, color2, alpha = 0.5) {
    const blendedColor = color1.map((channel, index) =>
        Math.round(channel * alpha + color2[index] * (1 - alpha))
    );
    return blendedColor;
    //return [...blendedColor, 1]; // Add alpha channel with value 1
}

function blendColor() {
    const newColor = blendColors(dark, light);
    //if (dir == 'right') {
    light = newColor;
    console.log('new color: ', light);
    colorLight.style.background = `rgba(${light})`;
    currentColors = [dark, light];
    //}
}
// Example usage:
//const color1 = [120, 200, 50];
//const color2 = [50, 255, 170];
//const blendedColor = blendColors(color1, color2, 0.5);

function swapColor() {
    [dark, light] = [light, dark];
    updateColor([dark, light]);
}

export function toolbarSwapColor() {
    [dark, light] = [light, dark];
    colorDark.style.background = `rgba(${dark})`;
    colorLight.style.background = `rgba(${light})`;
    currentColors = [dark, light];
    return currentColors;
}

// Helper function to convert "rgba(170, 85, 0, 1)" -> [170, 85, 0, 1]
function parseRgbaString(rgbaStr) {
    return rgbaStr.match(/[\d.]+/g).map(Number);
}

export function closePalette() {
    removePaletteEvents();
    container.style.display = 'none';
    currentColors = [dark, light];
    onRequestClose = null;
}

function requestPaletteClose() {
    if (onRequestClose) onRequestClose();
    else closePalette();
}

function handleKeyboard(event) {
    switch (event.key) {

        case 'Escape':
        case 'Enter':
            requestPaletteClose();
            break;
    }
}

function addPaletteEvents() {
    document.addEventListener('keydown', handleKeyboard);
    document.getElementById('paletteContainerClose').addEventListener('click', requestPaletteClose);
    document.getElementById('swapColorButton').addEventListener('click', swapColor);
    document.getElementById('blendRightButton').addEventListener('click', blendColor);
    addRecentColorHandlers();
    addCommonColorsHandler();
}

function removePaletteEvents() {
    document.removeEventListener('keydown', handleKeyboard);
    document.getElementById('paletteContainerClose').removeEventListener('click', requestPaletteClose);
    document.getElementById('swapColorButton').removeEventListener('click', swapColor);
    document.getElementById('blendRightButton').removeEventListener('click', blendColor);
    removeRecentColorHandlers();
    removeCommonColorsHandler();
}

export function pickColor(requestClose = null) {
    onRequestClose = requestClose;
    container.style.display = 'block';
    if (!colorDark.style.background) colorDark.style.background = '#000';
    if (!colorLight.style.background) colorLight.style.background = '#fff';

    addPaletteEvents();
}