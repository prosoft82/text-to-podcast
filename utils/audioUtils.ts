// Decodes base64 string to a Uint8Array
export const decodeBase64 = (base64: string): Uint8Array => {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

// Decodes raw PCM data into an AudioBuffer
// Gemini TTS typically returns 24kHz mono PCM
export const decodeAudioData = (
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number = 24000,
  numChannels: number = 1
): AudioBuffer => {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      // Convert Int16 to Float32 (-1.0 to 1.0)
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
};

// Helper to split long text into manageable chunks by sentence/paragraph
// to avoid token limits and ensure "no word left behind"
export const splitTextIntoSegments = (text: string): string[] => {
  // Normalize newlines
  const normalizedText = text.replace(/\r\n/g, '\n');
  
  // Split by paragraphs first
  const paragraphs = normalizedText.split(/\n+/).filter(p => p.trim().length > 0);
  const chunks: string[] = [];
  const CHUNK_LIMIT = 1000; // Increased for faster processing

  for (const para of paragraphs) {
    // If paragraph fits, keep it
    if (para.length < CHUNK_LIMIT) {
      chunks.push(para);
    } else {
      // Split by sentence endings. 
      // Supports English (. ! ?) and Persian (. ! ؟)
      // \u061F is the Persian question mark.
      const sentenceRegex = /[^.!?\u061F]+[.!?\u061F]+|[^.!?\u061F]+$/g;
      const sentences = para.match(sentenceRegex) || [para];
      
      let currentChunk = "";
      
      for (const sentence of sentences) {
        if ((currentChunk + sentence).length > CHUNK_LIMIT) {
          if (currentChunk.trim()) {
             chunks.push(currentChunk.trim());
          }
          currentChunk = sentence;
        } else {
          currentChunk += sentence;
        }
      }
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
    }
  }
  return chunks;
};

// --- New Functions for Downloading ---

// Merges an array of AudioBuffers into a single AudioBuffer
export const mergeBuffers = (buffers: AudioBuffer[], ctx: AudioContext): AudioBuffer | null => {
  if (!buffers || buffers.length === 0) return null;
  
  const totalLength = buffers.reduce((acc, b) => acc + b.length, 0);
  const numberOfChannels = buffers[0].numberOfChannels;
  const tmp = ctx.createBuffer(numberOfChannels, totalLength, buffers[0].sampleRate);

  for (let channel = 0; channel < numberOfChannels; channel++) {
    const channelData = tmp.getChannelData(channel);
    let offset = 0;
    for (const buffer of buffers) {
      channelData.set(buffer.getChannelData(channel), offset);
      offset += buffer.length;
    }
  }
  return tmp;
};

// Encodes an AudioBuffer to a WAV file Blob
export const audioBufferToWav = (buffer: AudioBuffer): Blob => {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const bufferArray = new ArrayBuffer(length);
  const view = new DataView(bufferArray);
  const channels = [];
  let i;
  let sample;
  let offset = 0;
  let pos = 0;

  // write WAVE header
  setUint32(0x46464952); // "RIFF"
  setUint32(length - 8); // file length - 8
  setUint32(0x45564157); // "WAVE"

  setUint32(0x20746d66); // "fmt " chunk
  setUint32(16); // length = 16
  setUint16(1); // PCM (uncompressed)
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
  setUint16(numOfChan * 2); // block-align
  setUint16(16); // 16-bit (hardcoded in this implementation)

  setUint32(0x61746164); // "data" - chunk
  setUint32(length - pos - 4); // chunk length

  // write interleaved data
  for (i = 0; i < buffer.numberOfChannels; i++)
    channels.push(buffer.getChannelData(i));

  while (pos < buffer.length) {
    for (i = 0; i < numOfChan; i++) {
      // clamp
      sample = Math.max(-1, Math.min(1, channels[i][pos])); 
      // scale to 16-bit signed int
      sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0; 
      view.setInt16(offset, sample, true);
      offset += 2;
    }
    pos++;
  }

  return new Blob([bufferArray], { type: 'audio/wav' });

  function setUint16(data: number) {
    view.setUint16(offset, data, true);
    offset += 2;
  }

  function setUint32(data: number) {
    view.setUint32(offset, data, true);
    offset += 4;
  }
};