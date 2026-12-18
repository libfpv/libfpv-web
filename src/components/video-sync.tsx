"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

type Sync = { lead: HTMLVideoElement | null; setLead: (v: HTMLVideoElement | null) => void };

const VideoSyncContext = createContext<Sync | null>(null);

/**
 * Pairs two copies of one clip: the first `GameVideo` inside leads, and a
 * `FeedBackdrop` with `follow` plays only while it plays, at its time. So a
 * page's blurred backdrop waits for the clip in its card and stays in step.
 */
export function VideoSync({ children }: { children: ReactNode }) {
  const [lead, setLead] = useState<HTMLVideoElement | null>(null);
  return <VideoSyncContext.Provider value={{ lead, setLead }}>{children}</VideoSyncContext.Provider>;
}

/** A ref callback that makes this video the lead, inside a `VideoSync`. */
export function useLeadRef() {
  const sync = useContext(VideoSyncContext);
  return sync?.setLead;
}

/** The lead video of the enclosing `VideoSync`, if any. */
export function useLead() {
  return useContext(VideoSyncContext)?.lead ?? null;
}
