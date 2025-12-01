import React from 'react';
import { Mic, Radio } from 'lucide-react';

const Header: React.FC = () => {
  return (
    <header className="w-full p-6 flex items-center justify-between border-b border-white/10 bg-slate-900/50 backdrop-blur-md sticky top-0 z-50">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-gradient-to-tr from-indigo-500 to-purple-500 rounded-lg shadow-lg shadow-indigo-500/20">
          <Mic className="text-white w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-slate-400">
            PodGenie
          </h1>
          <p className="text-xs text-slate-400">Long-form Text to Audio</p>
        </div>
      </div>
      <div className="hidden sm:flex items-center gap-2 text-xs font-mono text-indigo-300 bg-indigo-950/50 px-3 py-1 rounded-full border border-indigo-500/30">
        <Radio className="w-3 h-3 animate-pulse" />
        <span>Gemini 2.5 Flash TTS</span>
      </div>
    </header>
  );
};

export default Header;