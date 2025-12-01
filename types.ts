export enum Language {
  ENGLISH = 'en',
  PERSIAN = 'fa'
}

export enum VoiceName {
  PUCK = 'Puck',
  CHARON = 'Charon',
  KORE = 'Kore',
  FENRIR = 'Fenrir',
  ZEPHYR = 'Zephyr'
}

export interface AudioSegment {
  id: string;
  text: string;
  audioBuffer: AudioBuffer | null;
  status: 'pending' | 'generating' | 'ready' | 'playing' | 'played' | 'error';
}

export interface PodcastState {
  segments: AudioSegment[];
  currentIndex: number;
  isPlaying: boolean;
  isGenerating: boolean;
}