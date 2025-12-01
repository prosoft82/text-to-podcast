import React, { useEffect, useState } from 'react';

interface AudioVisualizerProps {
  isPlaying: boolean;
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ isPlaying }) => {
  const [bars, setBars] = useState<number[]>(new Array(20).fill(10));

  useEffect(() => {
    let animationFrame: number;

    const animate = () => {
      if (isPlaying) {
        setBars((prev) =>
          prev.map(() => Math.max(10, Math.random() * 100)) 
        );
      } else {
        setBars(new Array(20).fill(10));
      }
      
      if (isPlaying) {
          // Slow down animation slightly
          setTimeout(() => {
             animationFrame = requestAnimationFrame(animate);
          }, 50)
      }
    };

    if (isPlaying) {
      animate();
    } else {
       setBars(new Array(20).fill(10));
    }

    return () => cancelAnimationFrame(animationFrame);
  }, [isPlaying]);

  return (
    <div className="flex items-end justify-center gap-1 h-24 w-full overflow-hidden px-10">
      {bars.map((height, i) => (
        <div
          key={i}
          className="w-2 bg-gradient-to-t from-indigo-500 to-purple-400 rounded-t-full transition-all duration-100 ease-in-out opacity-80"
          style={{ height: `${height}%` }}
        />
      ))}
    </div>
  );
};

export default AudioVisualizer;