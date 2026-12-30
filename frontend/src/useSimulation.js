import { useEffect, useRef, useState } from 'react';

const STEP_SECONDS = 600;

function currentLocalSeconds() {
  const now = new Date();
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

export function useSimulation({ playing, speed, stepMode }) {
  const timeRef = useRef(currentLocalSeconds());
  const [displayTime, setDisplayTime] = useState(timeRef.current);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const stepModeRef = useRef(stepMode);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    stepModeRef.current = stepMode;
  }, [stepMode]);

  useEffect(() => {
    let raf;
    let last = performance.now();
    let lastUi = 0;

    const loop = (now) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (playingRef.current && !stepModeRef.current) {
        timeRef.current = (timeRef.current + dt * speedRef.current) % 86400;
      }
      if (now - lastUi > 100) {
        setDisplayTime(timeRef.current);
        lastUi = now;
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!stepMode || !playing) return undefined;
    const intervalMs = Math.max(250, (STEP_SECONDS * 1000) / Math.max(1, speed));
    const timer = setInterval(() => {
      timeRef.current =
        (Math.floor(timeRef.current / STEP_SECONDS) * STEP_SECONDS + STEP_SECONDS) % 86400;
      setDisplayTime(timeRef.current);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [stepMode, playing, speed]);

  const setTime = (seconds) => {
    timeRef.current = ((seconds % 86400) + 86400) % 86400;
    setDisplayTime(timeRef.current);
  };

  const stepForward = () => {
    setTime(
      Math.floor(timeRef.current / STEP_SECONDS) * STEP_SECONDS + STEP_SECONDS
    );
  };

  return { timeRef, displayTime, setTime, stepForward };
}
