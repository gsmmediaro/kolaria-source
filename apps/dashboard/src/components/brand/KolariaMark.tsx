"use client";

import {
  validateAvatarDefinition,
  type AvatarDefinition,
} from "@bible-strong/avatar-core";
import type { AvatarController } from "@bible-strong/avatar-react";
import "@bible-strong/avatar-react/styles.css";
import { cn } from "@notra/ui/lib/utils";
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import definitionJson from "@/brand/kolaria.avatar.json";

import styles from "./KolariaMark.module.css";

const parsedDefinition = validateAvatarDefinition(definitionJson);
const definition: AvatarDefinition | null = parsedDefinition.ok
  ? parsedDefinition.value
  : null;

const FALLBACK_BODY = "#009eb0" as const;

function asHexColor(value: string): `#${string}` {
  const normalized = value.trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(normalized)) {
    return definition?.colors.body ?? FALLBACK_BODY;
  }
  return normalized as `#${string}`;
}

const LOOPS = ["idle", "curious", "playful", "listening"] as const;
const ASK_LOOPS = ["curious", "listening", "idle"] as const;
const LOOK_DOWN = [
  "downward-gaze",
  "gentle-downward-gaze",
  "shy-downward",
] as const;

export type KolariaMood = "idle" | "ask" | "lookDown";

type LiveAvatar = typeof import("@bible-strong/avatar-react").Avatar;

class AvatarGuard extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {}
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function IndependentAvatar({
  Avatar,
  definition,
  size,
  mood,
}: {
  Avatar: LiveAvatar;
  definition: AvatarDefinition;
  size: number;
  mood: KolariaMood;
}) {
  const controller = useRef<AvatarController>(null);

  useEffect(() => {
    let timeout = 0;
    if (mood === "lookDown") {
      const look = () => {
        const expression =
          LOOK_DOWN[Math.floor(Math.random() * LOOK_DOWN.length)] ??
          "downward-gaze";
        controller.current?.setExpression?.(expression);
        timeout = window.setTimeout(look, 2200 + Math.random() * 1400);
      };
      controller.current?.setExpression("downward-gaze");
      timeout = window.setTimeout(look, 1600);
      return () => window.clearTimeout(timeout);
    }
    const pool = mood === "ask" ? ASK_LOOPS : LOOPS;
    const playNext = () => {
      const animation =
        pool[Math.floor(Math.random() * pool.length)] ?? "idle";
      try {
        controller.current?.play?.(animation);
      } catch {
        // Avatar player not ready.
      }
      timeout = window.setTimeout(playNext, 3800 + Math.random() * 2400);
    };
    timeout = window.setTimeout(playNext, 160 + Math.random() * 1400);
    return () => window.clearTimeout(timeout);
  }, [mood]);

  return (
    <AvatarGuard>
      <Avatar
        ref={controller}
        ariaLabel="Kolaria avatar"
        autoplay={false}
        className={styles.live}
        defaultExpression={mood === "lookDown" ? "downward-gaze" : "neutral"}
        definition={definition}
        size={size}
      />
    </AvatarGuard>
  );
}

export function KolariaMark({
  className = "h-9 w-9",
  size = 36,
  tone = "default",
  shape = "circle",
  body,
  src: srcOverride,
  mood = "idle",
}: {
  className?: string;
  size?: number | string;
  tone?: "default" | "onColor";
  shape?: "circle" | "tile" | "rect";
  body?: string;
  src?: string;
  mood?: KolariaMood;
}) {
  const src =
    srcOverride ??
    (tone === "onColor"
      ? "/brand/kolaria-avatar-dark.svg"
      : "/brand/kolaria-avatar.svg");
  const wrapRef = useRef<HTMLSpanElement>(null);
  const [imageReady, setImageReady] = useState(false);
  const [box, setBox] = useState(() => (typeof size === "number" ? size : 36));
  const [Avatar, setAvatar] = useState<LiveAvatar | null>(null);

  const markReady = useCallback(() => {
    setImageReady(true);
  }, []);

  useEffect(() => {
    const img = new window.Image();
    img.onload = markReady;
    img.onerror = markReady;
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      markReady();
    }
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [src, markReady]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) {
      return;
    }
    const read = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) {
        setBox(next);
      }
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [size, className]);

  useEffect(() => {
    if (!imageReady || !definition) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    let cancelled = false;
    const load = () => {
      void import("@bible-strong/avatar-react").then((mod) => {
        if (!cancelled) {
          setAvatar(() => mod.Avatar);
        }
      });
    };
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(load, { timeout: 2500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idle);
      };
    }
    const timeout = window.setTimeout(load, 1);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [imageReady]);

  const liveDefinition = useMemo<AvatarDefinition | null>(() => {
    if (!definition) {
      return null;
    }
    const nextBody = asHexColor(
      body ?? (tone === "onColor" ? "#ffffff" : definition.colors.body)
    );
    const inkBody = asHexColor("#171717");
    const nextEyes =
      nextBody === inkBody
        ? asHexColor("#f5f5f4")
        : asHexColor(definition.colors.eyes);
    const colorsChanged =
      nextBody !== definition.colors.body ||
      nextEyes !== definition.colors.eyes;
    if (!colorsChanged) {
      return definition;
    }
    return {
      ...definition,
      colors: {
        ...definition.colors,
        body: nextBody,
        eyes: nextEyes,
      },
    };
  }, [tone, body]);

  return (
    <span
      ref={wrapRef}
      aria-label="Kolaria avatar"
      className={cn(styles.wrap, className)}
      data-shape={shape}
      role="img"
      style={{
        width: size,
        height: size,
        backgroundImage: Avatar ? undefined : `url(${src})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {Avatar && liveDefinition ? (
        <IndependentAvatar
          Avatar={Avatar}
          definition={liveDefinition}
          key={mood}
          mood={mood}
          size={box}
        />
      ) : null}
    </span>
  );
}
