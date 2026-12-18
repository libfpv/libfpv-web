"use client";

import { useEffect, useRef } from "react";

import { useLead } from "@/components/video-sync";

// How far the backdrop may drift from its lead before it is put back (seconds).
const TOLERANCE = 0.15;

/**
 * The blurred clip behind a page's hero. With `follow`, it waits on its poster
 * for the `VideoSync` lead to play and then plays in step with it; otherwise
 * it plays on its own.
 */
export default function BackdropVideo({ media, follow }: { media: string; follow?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const synced = useLead();
  const lead = follow ? synced : null;

  useEffect(() => {
    const video = ref.current;
    if (!video || !lead) return;

    const align = () => {
      const d = lead.duration;
      let diff = video.currentTime - lead.currentTime;
      // around the loop point the two can be a whole clip apart and still in step
      if (Number.isFinite(d) && d > 0) diff = ((diff % d) + d * 1.5) % d - d / 2;
      if (Math.abs(diff) > TOLERANCE) video.currentTime = lead.currentTime;
    };
    const play = () => {
      video.currentTime = lead.currentTime;
      video.play().catch(() => {});
    };
    const pause = () => {
      video.pause();
      video.currentTime = lead.currentTime;
    };

    if (!lead.paused && lead.readyState >= 3) play();
    lead.addEventListener("playing", play);
    lead.addEventListener("pause", pause);
    lead.addEventListener("waiting", pause);
    lead.addEventListener("seeked", align);
    lead.addEventListener("timeupdate", align);
    // the backdrop buffering on its own lands it behind: catch up once it can play
    video.addEventListener("playing", align);
    return () => {
      lead.removeEventListener("playing", play);
      lead.removeEventListener("pause", pause);
      lead.removeEventListener("waiting", pause);
      lead.removeEventListener("seeked", align);
      lead.removeEventListener("timeupdate", align);
      video.removeEventListener("playing", align);
    };
  }, [lead]);

  return (
    <video
      ref={ref}
      className="h-full w-full scale-105 object-cover opacity-45"
      autoPlay={!follow}
      muted
      loop
      playsInline
      preload="auto"
      poster={`/games/${media}.jpg`}
    >
      {/* blur and saturation baked in (scripts/make-bg-clips.sh) */}
      <source src={`/games/${media}-bg.webm`} type="video/webm" />
      <source src={`/games/${media}-bg.mp4`} type="video/mp4" />
    </video>
  );
}
