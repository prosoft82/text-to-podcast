import { GoogleGenAI, Modality } from "@google/genai";
import { VoiceName, Language } from "../types";

// Use specific preview model optimized for TTS
const MODEL_NAME = "gemini-2.5-flash-preview-tts";

export const generateSpeechSegment = async (
  text: string,
  voice: VoiceName,
  language: Language
): Promise<string> => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key is missing");
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    // Explicit prompt to force reading and avoid summarization or refusals
    const prompt = `
      Task: Read the following text aloud verbatim.
      Language: ${language === Language.PERSIAN ? 'Persian (Farsi)' : 'English'}.
      Instructions:
      1. Read exactly what is written.
      2. Do NOT summarize, explain, or add introductory/concluding remarks.
      3. If the text contains code or technical terms, read them naturally.
      
      Text:
      "${text}"`;

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    });

    const candidate = response.candidates?.[0];

    // Check if the model returned text (refusal) instead of audio
    const textPart = candidate?.content?.parts?.find(p => p.text);
    if (textPart && textPart.text) {
        // If we got text back while asking for AUDIO modality, it's likely an error/refusal
        console.warn("Gemini returned text:", textPart.text);
        throw new Error(`Gemini refused to generate audio: ${textPart.text.slice(0, 100)}...`);
    }

    const audioPart = candidate?.content?.parts?.find(
      (p) => p.inlineData && p.inlineData.mimeType.startsWith('audio')
    );

    if (!audioPart || !audioPart.inlineData || !audioPart.inlineData.data) {
      throw new Error("No audio data returned from Gemini. The model might have filtered the content.");
    }

    return audioPart.inlineData.data;
  } catch (error: any) {
    console.error("Gemini TTS Error:", error);
    throw new Error(error.message || "Failed to generate speech segment.");
  }
};