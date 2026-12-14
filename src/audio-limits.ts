/** Shared capture and gateway bounds; previews retain only recent audio. */
export const MAX_RECORDING_SECONDS = 300;
export const MAX_WAV_BYTES = 44 + MAX_RECORDING_SECONDS * 16000 * 2;
export const PREVIEW_SECONDS = 30;
export const MAX_TRANSCRIPT_CHARACTERS = 32000;
