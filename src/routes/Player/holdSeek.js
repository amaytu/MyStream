// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Avançar/voltar segurando ◀ ▶ (docs/FUNCOES-TV.md §3).
// Toque curto: um passo fixo (ex.: 10 s). Segurando: a velocidade sobe por tempo pressionado,
// de 1x até 5x. O vídeo não toca acelerado (pesado na TV): só o alvo anda, e salta ao soltar.

const MAX_SPEED = 5;
// tempo segurando para subir uma marcha (1x → 2x → … → 5x)
const SPEED_STEP_MS = 600;
// 1x = 30 s de vídeo por segundo segurando; 5x = 150 s/s (2 h atravessadas em ~50 s)
const BASE_RATE = 30;
// repetição de tecla mais lenta que isso conta como pausa: não inventa salto gigante
const MAX_FRAME_MS = 250;

const holdSpeed = (heldMs) => {
    if (!(heldMs > 0)) return 1;
    return Math.min(MAX_SPEED, 1 + Math.floor(heldMs / SPEED_STEP_MS));
};

/**
 * Deslocamento (ms de vídeo) para um evento de tecla.
 * @param {1|-1} direction 1 avança, -1 volta
 * @param {number} tapStep passo do primeiro toque, em ms (configuração "pular" do player)
 * @param {number} heldMs há quanto tempo a tecla está pressionada (0 no primeiro evento)
 * @param {number} frameMs tempo desde o evento anterior da mesma tecla
 */
const holdSeekOffset = (direction, tapStep, heldMs, frameMs) => {
    if (heldMs <= 0) return direction * tapStep;
    const frame = Math.min(Math.max(frameMs, 0), MAX_FRAME_MS);
    return direction * BASE_RATE * holdSpeed(heldMs) * frame;
};

module.exports = { holdSpeed, holdSeekOffset, MAX_SPEED, SPEED_STEP_MS, BASE_RATE };
