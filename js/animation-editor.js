import { getSprite } from './sprite.js';

const defaultColors = [[0, 0, 0, 1], [255, 255, 255, 1]];

function cloneColors(colors) {
    return (colors || defaultColors).map(color => color.slice());
}

function normalizeFrame(frame, fallbackSprite) {
    if (typeof frame === 'number') {
        return { sprite: frame, colors: cloneColors() };
    }

    return {
        sprite: frame.sprite ?? fallbackSprite,
        colors: cloneColors(frame.colors)
    };
}

export function createAnimationEditor({
    initialAnimations = [],
    initialFps = 6,
    initialPlaybackMode = 'forward',
    initialSprite = 1,
    pickSprite,
    onSave,
    onRequestClose
}) {
    const container = document.getElementById('animationEditor');
    const sequenceList = document.getElementById('animationSequenceList');
    const previewCanvas = document.getElementById('animationPreviewCanvas');
    const previewLabel = document.getElementById('animationPreviewLabel');
    const frameCounter = document.getElementById('animationFrameCounter');
    const fpsInput = document.getElementById('animationFpsInput');
    const playbackModeSelect = document.getElementById('animationPlaybackMode');
    const addSequenceButton = document.getElementById('animationAddSequence');
    const doneButton = document.getElementById('animationDone');
    const closeButton = document.getElementById('animationEditorClose');

    if (!container || !sequenceList || !previewCanvas || !previewLabel ||
        !frameCounter || !fpsInput || !playbackModeSelect || !addSequenceButton || !doneButton || !closeButton) {
        throw new Error('Animation editor is missing required controls.');
    }
    if (typeof pickSprite !== 'function' || typeof onSave !== 'function' ||
        typeof onRequestClose !== 'function') {
        throw new TypeError('Animation editor requires sprite picker, save, and close callbacks.');
    }

    let sequences = initialAnimations.map(animation => ({
        id: animation.id,
        frames: animation.frames.map(frame => normalizeFrame(frame, initialSprite))
    }));
    let nextSequenceId = Math.max(0, ...sequences.map(sequence => sequence.id)) + 1;
    let playingSequenceId = null;
    let currentFrame = 0;
    let playbackDirection = 1;
    let lastTick = 0;
    let animationFrameRequest = null;
    let isOpen = false;
    let isSaved = false;
    const previewContext = previewCanvas.getContext('2d');

    const clearPreview = () => {
        previewContext.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        previewLabel.textContent = 'Select play on an animation to preview';
        frameCounter.textContent = 'Frame: - / -';
        sequenceList.querySelectorAll('.animation-frame.active-frame')
            .forEach(frame => frame.classList.remove('active-frame'));
    };

    const renderPreview = () => {
        const sequence = sequences.find(item => item.id === playingSequenceId);
        if (!sequence || sequence.frames.length === 0) {
            clearPreview();
            return;
        }

        const frameIndex = currentFrame % sequence.frames.length;
        const frame = sequence.frames[frameIndex];
        previewContext.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        previewContext.drawImage(getSprite(frame.sprite, frame.colors), 0, 0);
        previewLabel.textContent = `Previewing animation #${String(sequence.id).padStart(2, '0')}`;
        frameCounter.textContent = `Frame: ${frameIndex + 1} / ${sequence.frames.length}`;

        sequenceList.querySelectorAll('.animation-frame.active-frame')
            .forEach(item => item.classList.remove('active-frame'));
        sequenceList.querySelector(
            `.animation-frame[data-sequence-id="${sequence.id}"][data-frame-index="${frameIndex}"]`
        )?.classList.add('active-frame');
    };

    const renderSequences = () => {
        sequenceList.replaceChildren();

        sequences.forEach(sequence => {
            const row = document.createElement('div');
            row.className = `animation-sequence-row${sequence.id === playingSequenceId ? ' playing' : ''}`;

            const sequenceLabel = document.createElement('span');
            sequenceLabel.className = 'animation-sequence-id';
            sequenceLabel.textContent = `#${String(sequence.id).padStart(2, '0')}`;

            const playButton = document.createElement('button');
            playButton.type = 'button';
            playButton.className = 'animation-icon-button animation-play-button';
            playButton.textContent = sequence.id === playingSequenceId ? 'stop' : 'play_arrow';
            playButton.setAttribute('aria-label', sequence.id === playingSequenceId
                ? `Stop animation ${sequence.id}`
                : `Preview animation ${sequence.id}`);
            playButton.addEventListener('click', () => {
                playingSequenceId = sequence.id === playingSequenceId ? null : sequence.id;
                const activeSequence = sequences.find(item => item.id === playingSequenceId);
                playbackDirection = playbackModeSelect.value === 'backward' ? -1 : 1;
                currentFrame = playbackModeSelect.value === 'backward' && activeSequence
                    ? activeSequence.frames.length - 1
                    : 0;
                lastTick = 0;
                renderSequences();
                renderPreview();
            });

            const track = document.createElement('div');
            track.className = 'animation-frame-track';

            sequence.frames.forEach((frame, frameIndex) => {
                const frameButton = document.createElement('button');
                frameButton.type = 'button';
                frameButton.className = 'animation-frame';
                frameButton.dataset.sequenceId = sequence.id;
                frameButton.dataset.frameIndex = frameIndex;
                frameButton.title = `Frame ${frameIndex + 1}: sprite ${frame.sprite} (click to change)`;
                frameButton.setAttribute('aria-label', `Change frame ${frameIndex + 1} sprite and colors`);

                const frameCanvas = document.createElement('canvas');
                frameCanvas.width = 32;
                frameCanvas.height = 32;
                frameCanvas.getContext('2d').drawImage(getSprite(frame.sprite, frame.colors), 0, 0);
                frameButton.appendChild(frameCanvas);
                frameButton.addEventListener('click', async () => {
                    const selection = await pickSprite(frame);
                    if (!selection) return;
                    sequence.frames[frameIndex] = {
                        sprite: selection.sprite,
                        colors: cloneColors(selection.colors)
                    };
                    renderSequences();
                    renderPreview();
                });
                track.appendChild(frameButton);
            });

            const addFrameButton = document.createElement('button');
            addFrameButton.type = 'button';
            addFrameButton.className = 'animation-step-button';
            addFrameButton.textContent = '+';
            addFrameButton.title = 'Add sprite frame';
            addFrameButton.setAttribute('aria-label', 'Add sprite frame');
            addFrameButton.addEventListener('click', async () => {
                const lastFrame = sequence.frames[sequence.frames.length - 1];
                const selection = await pickSprite({
                    sprite: initialSprite,
                    colors: cloneColors(lastFrame?.colors)
                });
                if (!selection) return;
                sequence.frames.push({
                    sprite: selection.sprite,
                    colors: cloneColors(selection.colors)
                });
                renderSequences();
                renderPreview();
            });

            const removeFrameButton = document.createElement('button');
            removeFrameButton.type = 'button';
            removeFrameButton.className = 'animation-step-button';
            removeFrameButton.textContent = '−';
            removeFrameButton.title = 'Remove last frame';
            removeFrameButton.setAttribute('aria-label', 'Remove last frame');
            removeFrameButton.disabled = sequence.frames.length <= 1;
            removeFrameButton.addEventListener('click', () => {
                if (sequence.frames.length <= 1) return;
                sequence.frames.pop();
                currentFrame = Math.min(currentFrame, sequence.frames.length - 1);
                renderSequences();
                renderPreview();
            });
            track.append(addFrameButton, removeFrameButton);

            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'animation-icon-button animation-delete-button';
            deleteButton.textContent = 'delete';
            deleteButton.title = 'Delete animation';
            deleteButton.setAttribute('aria-label', `Delete animation ${sequence.id}`);
            deleteButton.addEventListener('click', () => {
                sequences = sequences.filter(item => item.id !== sequence.id);
                if (playingSequenceId === sequence.id) playingSequenceId = null;
                currentFrame = 0;
                renderSequences();
                renderPreview();
            });

            row.append(sequenceLabel, playButton, track, deleteButton);
            sequenceList.appendChild(row);
        });
    };

    const addSequence = () => {
        sequences.push({
            id: nextSequenceId++,
            frames: [{
                sprite: initialSprite,
                colors: cloneColors()
            }]
        });
        renderSequences();
    };

    const tick = now => {
        if (!isOpen) return;

        const sequence = sequences.find(item => item.id === playingSequenceId);
        if (sequence?.frames.length) {
            const fps = Math.max(1, Math.min(60, Number(fpsInput.value) || 6));
            const interval = 1000 / fps;
            if (!lastTick) {
                lastTick = now;
            } else if (now - lastTick >= interval) {
                lastTick = now;
                const frameCount = sequence.frames.length;
                switch (playbackModeSelect.value) {
                    case 'backward':
                        currentFrame = (currentFrame - 1 + frameCount) % frameCount;
                        break;
                    case 'pingpong':
                        if (frameCount > 1) {
                            const nextFrame = currentFrame + playbackDirection;
                            if (nextFrame < 0 || nextFrame >= frameCount) {
                                playbackDirection *= -1;
                            }
                            currentFrame += playbackDirection;
                        }
                        break;
                    case 'shuffle':
                        if (frameCount > 1) {
                            currentFrame = (currentFrame + 1 + Math.floor(Math.random() * (frameCount - 1))) % frameCount;
                        }
                        break;
                    case 'forward':
                    default:
                        currentFrame = (currentFrame + 1) % frameCount;
                        break;
                }
                renderPreview();
            }
        }
        animationFrameRequest = requestAnimationFrame(tick);
    };

    const requestClose = () => onRequestClose();

    const destroy = () => {
        if (!isOpen) return;
        isOpen = false;
        if (animationFrameRequest !== null) cancelAnimationFrame(animationFrameRequest);
        addSequenceButton.removeEventListener('click', addSequence);
        doneButton.removeEventListener('click', requestClose);
        closeButton.removeEventListener('click', requestClose);
        playbackModeSelect.removeEventListener('change', resetPlayback);
    };

    const save = () => {
        if (isSaved) return;
        isSaved = true;
        const fps = Math.max(1, Math.min(60, Number(fpsInput.value) || 6));
        try {
            onSave(sequences.map(sequence => ({
                id: sequence.id,
                frames: sequence.frames.map(frame => ({
                    sprite: frame.sprite,
                    colors: cloneColors(frame.colors)
                }))
            })), fps, playbackModeSelect.value);
        } finally {
            destroy();
        }
    };

    const open = () => {
        if (isOpen) return;
        isOpen = true;
        isSaved = false;
        fpsInput.value = String(initialFps);
        playbackModeSelect.value = initialPlaybackMode;
        addSequenceButton.addEventListener('click', addSequence);
        doneButton.addEventListener('click', requestClose);
        closeButton.addEventListener('click', requestClose);
        playbackModeSelect.addEventListener('change', resetPlayback);
        renderSequences();
        renderPreview();
        animationFrameRequest = requestAnimationFrame(tick);
        addSequenceButton.focus();
    };

    function resetPlayback() {
        const sequence = sequences.find(item => item.id === playingSequenceId);
        playbackDirection = playbackModeSelect.value === 'backward' ? -1 : 1;
        currentFrame = playbackModeSelect.value === 'backward' && sequence
            ? sequence.frames.length - 1
            : 0;
        lastTick = 0;
        renderPreview();
    }

    return { open, save, destroy };
}
