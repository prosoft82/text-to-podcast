import React, { useState, useRef, useEffect } from 'react';
import { Play, Square, Loader2, Wand2, Globe, User, RefreshCw, RotateCcw, AlertCircle, Pause, Download, Trash2, Clock } from 'lucide-react';
import Header from './components/Header';
import AudioVisualizer from './components/AudioVisualizer';
import { generateSpeechSegment } from './services/geminiService';
import { decodeBase64, decodeAudioData, splitTextIntoSegments, mergeBuffers, audioBufferToWav } from './utils/audioUtils';
import { Language, VoiceName, AudioSegment } from './types';
import { v4 as uuidv4 } from 'uuid';

const SAMPLE_RATE = 24000;
const CONCURRENCY_LIMIT = 4; // Speed up by processing 4 segments at once

const App: React.FC = () => {
  // State
  const [inputText, setInputText] = useState<string>('');
  const [language, setLanguage] = useState<Language>(Language.ENGLISH);
  const [selectedVoice, setSelectedVoice] = useState<VoiceName>(VoiceName.KORE);
  
  const [segments, setSegments] = useState<AudioSegment[]>([]);
  const [currentSegmentIndex, setCurrentSegmentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingProgress, setProcessingProgress] = useState<string>('');

  // Audio Context Refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const segmentQueueRef = useRef<AudioSegment[]>([]); // Ref to keep track in callbacks
  
  // State Refs for Async Access
  const isPlayingRef = useRef<boolean>(false);
  const currentSegmentIndexRef = useRef<number>(-1);

  // Initialize AudioContext
  useEffect(() => {
    const initAudio = () => {
        if (!audioContextRef.current) {
            audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
                sampleRate: SAMPLE_RATE
            });
        }
    };
    window.addEventListener('click', initAudio, { once: true });
    return () => {
        if (audioContextRef.current) {
            audioContextRef.current.close();
        }
    };
  }, []);

  // Sync Ref with State
  useEffect(() => {
    segmentQueueRef.current = segments;
  }, [segments]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    currentSegmentIndexRef.current = currentSegmentIndex;
  }, [currentSegmentIndex]);

  // Calculate Duration
  const getTotalDuration = () => {
    const duration = segments.reduce((acc, seg) => {
        if (seg.audioBuffer) return acc + seg.audioBuffer.duration;
        return acc;
    }, 0);
    
    const minutes = Math.floor(duration / 60);
    const seconds = Math.floor(duration % 60);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const handleGenerate = async () => {
    if (!inputText.trim()) return;

    // Reset State
    stopPlayback();
    setIsProcessing(true);
    setSegments([]);
    setCurrentSegmentIndex(-1);
    setProcessingProgress('Analyzing text...');

    // 1. Split Text
    const textChunks = splitTextIntoSegments(inputText);
    const newSegments: AudioSegment[] = textChunks.map(chunk => ({
      id: uuidv4(),
      text: chunk,
      audioBuffer: null,
      status: 'pending'
    }));

    setSegments(newSegments);
    segmentQueueRef.current = newSegments;

    // 2. Process Chunks Concurrently
    try {
        processQueue(newSegments);
    } catch (e) {
        console.error(e);
        setIsProcessing(false);
    }
  };

  const processQueue = async (queueItems: AudioSegment[]) => {
    let currentIndex = 0;
    let activeRequests = 0;
    let completedCount = 0;

    const processNext = () => {
        // If all started and none active, we are done
        if (currentIndex >= queueItems.length && activeRequests === 0) {
            setIsProcessing(false);
            setProcessingProgress('Completed');
            return;
        }

        // Start as many as allowed
        while (activeRequests < CONCURRENCY_LIMIT && currentIndex < queueItems.length) {
            const indexToProcess = currentIndex;
            currentIndex++;
            activeRequests++;
            
            // Trigger async process
            processItem(indexToProcess).finally(() => {
                activeRequests--;
                completedCount++;
                setProcessingProgress(`Generated ${completedCount} of ${queueItems.length} segments...`);
                // Recursive step to fill the slot
                processNext();
            });
        }
    };

    const processItem = async (index: number) => {
        const item = segmentQueueRef.current[index];
        if (!item) return;
        
        if (item.status === 'ready') return; 

        updateSegmentStatus(item.id, 'generating');

        try {
            // We use the refs/state for voice/lang as they don't change during gen usually, 
            // but cleaner to pass them if we wanted per-segment config.
            const base64Audio = await generateSpeechSegment(item.text, selectedVoice, language);
            
            if (!audioContextRef.current) {
                 audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
                    sampleRate: SAMPLE_RATE
                });
            }

            const audioBytes = decodeBase64(base64Audio);
            const audioBuffer = decodeAudioData(audioBytes, audioContextRef.current, SAMPLE_RATE);

            updateSegmentStatus(item.id, 'ready', audioBuffer);
            
            // Auto-play logic with Refs to avoid stale state
            const currentIdx = currentSegmentIndexRef.current;
            const isPlayingNow = isPlayingRef.current;

            if (index === 0 && !isPlayingNow && currentIdx === -1) {
                // Start playing the first one immediately if nothing is playing
                playSegment(0, audioBuffer);
            } else if (index === currentIdx + 1 && !isPlayingNow && index > 0) {
                 // If we caught up to playback (e.g., previous one finished while this was generating)
                 // Logic: If playback stopped because it ran out of buffer, resume.
                 // Check if previous segment is 'played'.
                 const prevSeg = segmentQueueRef.current[index - 1];
                 if (prevSeg && prevSeg.status === 'played') {
                     playSegment(index, audioBuffer);
                 }
            }

        } catch (error) {
            console.error("Error generating segment", item.id, error);
            updateSegmentStatus(item.id, 'error');
        }
    };

    // Kick off the loop
    processNext();
  };

  const retrySegment = async (id: string) => {
      const index = segments.findIndex(s => s.id === id);
      if (index === -1) return;
      
      const segment = segments[index];
      updateSegmentStatus(id, 'generating');

      try {
          const base64Audio = await generateSpeechSegment(segment.text, selectedVoice, language);
           if (!audioContextRef.current) {
                 audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
                    sampleRate: SAMPLE_RATE
                });
            }
          const audioBytes = decodeBase64(base64Audio);
          const audioBuffer = decodeAudioData(audioBytes, audioContextRef.current, SAMPLE_RATE);
          
          updateSegmentStatus(id, 'ready', audioBuffer);
      } catch (e) {
          console.error(e);
          updateSegmentStatus(id, 'error');
      }
  };

  const updateSegmentStatus = (id: string, status: AudioSegment['status'], buffer?: AudioBuffer) => {
    setSegments(prev => prev.map(s => {
        if (s.id === id) {
            return { ...s, status, ...(buffer ? { audioBuffer: buffer } : {}) };
        }
        return s;
    }));
  };

  const playSegment = (index: number, buffer: AudioBuffer) => {
      if (!audioContextRef.current) return;

      // Stop previous
      if (audioSourceRef.current) {
          try { audioSourceRef.current.stop(); } catch(e) {}
      }

      const source = audioContextRef.current.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContextRef.current.destination);
      
      source.onended = () => {
          handleSegmentEnd(index);
      };

      audioSourceRef.current = source;
      source.start();
      
      setIsPlaying(true);
      setCurrentSegmentIndex(index);
      updateSegmentStatus(segmentQueueRef.current[index].id, 'playing');
  };

  const handleSegmentEnd = (finishedIndex: number) => {
      // Mark finished
      updateSegmentStatus(segmentQueueRef.current[finishedIndex].id, 'played');
      
      const nextIndex = finishedIndex + 1;
      if (nextIndex < segmentQueueRef.current.length) {
          const nextSegment = segmentQueueRef.current[nextIndex];
          
          if (nextSegment.status === 'ready' && nextSegment.audioBuffer) {
              playSegment(nextIndex, nextSegment.audioBuffer);
          } else if (nextSegment.status === 'error') {
               setIsPlaying(false);
               setCurrentSegmentIndex(nextIndex); // Stop at error so user sees it
          } else {
              // Buffer underrun (still generating)
              setIsPlaying(false);
              setCurrentSegmentIndex(nextIndex); // Advance index so user sees we are waiting here
          }
      } else {
          setIsPlaying(false);
          setCurrentSegmentIndex(-1);
      }
  };

  const stopPlayback = () => {
    if (audioSourceRef.current) {
        try { audioSourceRef.current.stop(); } catch(e) {}
        audioSourceRef.current = null;
    }
    setIsPlaying(false);
  };

  const togglePlayback = () => {
      if (isPlaying) {
          if (audioContextRef.current?.state === 'running') {
              audioContextRef.current.suspend();
              setIsPlaying(false);
          }
      } else {
          if (audioContextRef.current?.state === 'suspended') {
              audioContextRef.current.resume();
              setIsPlaying(true);
          } else {
               // Start from current index or 0
               const idx = currentSegmentIndex >= 0 ? currentSegmentIndex : 0;
               const seg = segments[idx];
               if (seg?.audioBuffer) {
                   playSegment(idx, seg.audioBuffer);
               } else if (seg?.status === 'played' && segments[0]?.audioBuffer) {
                   // Restart if finished
                   playSegment(0, segments[0].audioBuffer);
               }
          }
      }
  };

  const handleDownload = () => {
    if (!audioContextRef.current) return;
    
    const validBuffers = segments
        .filter(s => s.audioBuffer !== null)
        .map(s => s.audioBuffer!);
        
    if (validBuffers.length === 0) return;

    const merged = mergeBuffers(validBuffers, audioContextRef.current);
    if (merged) {
        const wavBlob = audioBufferToWav(merged);
        const url = URL.createObjectURL(wavBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `podgenie-${new Date().getTime()}.wav`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
  };

  const handleClear = () => {
      stopPlayback();
      setSegments([]);
      setInputText('');
      setCurrentSegmentIndex(-1);
      setProcessingProgress('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B1120] text-white font-sans">
      <Header />

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 md:p-8 flex flex-col lg:flex-row gap-8">
        
        {/* Left Panel: Inputs */}
        <div className="flex-1 flex flex-col gap-6 min-w-0">
          
          {/* Settings Bar */}
          <div className="bg-slate-800/50 rounded-2xl p-1.5 flex flex-wrap gap-2 border border-slate-700/50 shadow-xl">
            <button
              onClick={() => setLanguage(Language.ENGLISH)}
              className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                language === Language.ENGLISH
                  ? 'bg-slate-700 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <Globe className="w-4 h-4" />
              English
            </button>
            <button
              onClick={() => setLanguage(Language.PERSIAN)}
              className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                language === Language.PERSIAN
                  ? 'bg-slate-700 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <Globe className="w-4 h-4" />
              Persian
            </button>
          </div>

           <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {Object.values(VoiceName).map((voice) => (
                <button
                  key={voice}
                  onClick={() => setSelectedVoice(voice)}
                  className={`flex flex-col items-center justify-center gap-2 p-3 rounded-xl border transition-all duration-200 ${
                    selectedVoice === voice
                      ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
                      : 'bg-slate-800/30 border-slate-700/30 text-slate-400 hover:border-slate-600 hover:bg-slate-800'
                  }`}
                >
                  <User className="w-5 h-5" />
                  <span className="text-xs font-medium">{voice}</span>
                </button>
              ))}
            </div>

          {/* Text Area */}
          <div className="relative flex-1 min-h-[300px] group">
            <div className="absolute inset-0 bg-gradient-to-b from-indigo-500/5 to-transparent rounded-2xl pointer-events-none" />
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={language === Language.PERSIAN ? "متن خود را اینجا وارد کنید..." : "Paste your text here to convert into a podcast..."}
              className={`w-full h-full bg-slate-800/30 border border-slate-700/50 rounded-2xl p-6 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-all placeholder-slate-500 text-lg leading-relaxed shadow-inner ${
                language === Language.PERSIAN ? 'text-right font-farsi' : 'text-left'
              }`}
              spellCheck={false}
            />
            {inputText.length > 0 && (
                <div className="absolute bottom-4 right-4 flex items-center gap-3">
                    <button 
                        onClick={handleClear}
                        className="p-2 rounded-lg bg-slate-800 hover:bg-red-900/50 text-slate-400 hover:text-red-400 transition-colors border border-slate-700"
                        title="Clear all"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                    <div className="text-xs text-slate-500 font-mono bg-slate-900/80 px-2 py-2 rounded-md backdrop-blur-sm border border-slate-800">
                        {inputText.length} chars
                    </div>
                </div>
            )}
          </div>

          {/* Generate Button */}
          <button
            onClick={handleGenerate}
            disabled={!inputText.trim() || isProcessing}
            className={`w-full py-4 rounded-xl flex items-center justify-center gap-3 font-bold text-lg transition-all duration-300 shadow-lg shadow-indigo-900/20 ${
              !inputText.trim() || isProcessing
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white transform hover:scale-[1.02] hover:shadow-indigo-500/25'
            }`}
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>{processingProgress || 'Processing...'}</span>
              </>
            ) : (
              <>
                <Wand2 className="w-6 h-6" />
                <span>Generate Podcast</span>
              </>
            )}
          </button>
        </div>

        {/* Right Panel: Timeline & Visualizer */}
        <div className="flex-1 flex flex-col bg-slate-900/50 rounded-3xl border border-slate-800 overflow-hidden backdrop-blur-sm min-w-0">
          
          {/* Visualizer Header */}
          <div className="h-40 bg-gradient-to-b from-slate-800/50 to-transparent relative flex flex-col justify-between p-6">
             <div className="flex justify-between items-start relative z-10">
                <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${isPlaying ? 'bg-green-500 animate-pulse' : 'bg-slate-600'}`} />
                    <div className="flex flex-col">
                         <span className="text-sm font-medium text-slate-400">
                            {isPlaying ? 'Now Playing' : 'Ready'}
                        </span>
                        {segments.length > 0 && (
                             <span className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                                <Clock className="w-3 h-3" /> {getTotalDuration()}
                             </span>
                        )}
                    </div>
                </div>
                
                <div className="flex items-center gap-2">
                    {segments.length > 0 && segments.some(s => s.audioBuffer) && (
                        <button 
                            onClick={handleDownload}
                            className="p-3 bg-slate-800 text-white rounded-full hover:bg-slate-700 transition-colors border border-slate-700"
                            title="Download full podcast"
                        >
                            <Download className="w-5 h-5" />
                        </button>
                    )}
                    {segments.length > 0 && (
                        <button 
                            onClick={togglePlayback}
                            className="p-3 bg-white text-slate-900 rounded-full hover:bg-indigo-50 transition-colors shadow-lg shadow-black/20"
                        >
                            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                        </button>
                    )}
                </div>
             </div>
             
             <div className="absolute bottom-0 left-0 right-0">
                <AudioVisualizer isPlaying={isPlaying} />
             </div>
          </div>

          {/* Timeline List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 scroll-smooth">
            {segments.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-4 opacity-60">
                <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center">
                    <Play className="w-6 h-6 ml-1" />
                </div>
                <p className="text-sm">Your generated podcast segments will appear here</p>
              </div>
            ) : (
              segments.map((segment, index) => (
                <div
                  key={segment.id}
                  onClick={() => {
                      if (segment.status === 'ready' || segment.status === 'played') {
                          playSegment(index, segment.audioBuffer!);
                      }
                  }}
                  className={`group relative p-4 rounded-xl border transition-all duration-300 cursor-pointer ${
                    index === currentSegmentIndex
                      ? 'bg-indigo-900/20 border-indigo-500/50 shadow-lg shadow-indigo-900/10 scale-[1.02] z-10'
                      : 'bg-slate-800/40 border-slate-700/30 hover:bg-slate-800/60 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start gap-4">
                    {/* Status Icon */}
                    <div className="mt-1 shrink-0">
                        {segment.status === 'generating' && (
                            <Loader2 className="w-5 h-5 text-indigo-400 animate-spin" />
                        )}
                        {(segment.status === 'ready' || segment.status === 'played') && index !== currentSegmentIndex && (
                            <div className="w-5 h-5 rounded-full border-2 border-indigo-500/50 flex items-center justify-center">
                                <div className="w-2 h-2 bg-indigo-500 rounded-full" />
                            </div>
                        )}
                        {index === currentSegmentIndex && (
                             <div className="w-5 h-5 rounded-full bg-indigo-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
                                <div className="w-2 h-2 bg-white rounded-sm animate-bounce" />
                            </div>
                        )}
                        {segment.status === 'error' && (
                            <AlertCircle className="w-5 h-5 text-red-500" />
                        )}
                        {segment.status === 'pending' && (
                            <div className="w-5 h-5 rounded-full border-2 border-slate-700" />
                        )}
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-xs font-mono text-slate-500">Segment {index + 1}</span>
                         {segment.status === 'error' && (
                             <button 
                                onClick={(e) => {
                                    e.stopPropagation();
                                    retrySegment(segment.id);
                                }}
                                className="p-1 text-slate-400 hover:text-white hover:bg-slate-700 rounded-md transition-colors"
                                title="Retry segment"
                            >
                                <RotateCcw className="w-3 h-3" />
                             </button>
                         )}
                      </div>
                      <p className={`text-sm text-slate-300 line-clamp-2 ${language === Language.PERSIAN ? 'font-farsi text-right' : ''}`}>
                        {segment.text}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

      </main>
    </div>
  );
};

export default App;