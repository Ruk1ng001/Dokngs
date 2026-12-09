import { createUniqueId } from "solid-js"
import type { NewSessionWordmark } from "./wordmark"
import "./wordmark.css"

export function DokngWordmark(props: Parameters<typeof NewSessionWordmark>[0]) {
  return (
    <div
      data-component="new-session-wordmark"
      aria-hidden="true"
      class="pointer-events-none mx-auto w-full max-w-[720px] text-v2-background-bg-inverse"
    >
      <div ref={props.ref} data-slot="wordmark-box" class="relative mx-auto w-4/5">
        <WordmarkBrand class="block aspect-[720/129] w-full opacity-[0.16]" />
        <WordmarkBrand class="wordmark-shimmer absolute inset-0 aspect-[720/129] w-full" />
      </div>
    </div>
  )
}

// [dokng] Preserve the branded pixel wordmark inside the v2 reveal and shimmer layers.
function WordmarkBrand(props: { class?: string }) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1024 200"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <g opacity="0.6">
        <g mask={`url(#${mask})`} fill="currentColor" shape-rendering="crispEdges">
          {/* ============ D ============ x=80 */}
          <g transform="translate(80,44)">
            <rect x="0" y="0" width="56" height="24" />
            <rect x="0" y="0" width="24" height="112" />
            <rect x="0" y="88" width="56" height="24" />
            <rect x="48" y="16" width="16" height="16" />
            <rect x="56" y="24" width="16" height="64" />
            <rect x="48" y="80" width="16" height="16" />
          </g>
          {/* ============ O ============ x=232 */}
          <g transform="translate(232,44)">
            <rect x="16" y="0" width="40" height="24" />
            <rect x="16" y="88" width="40" height="24" />
            <rect x="0" y="16" width="24" height="80" />
            <rect x="48" y="16" width="24" height="80" />
            <rect x="8" y="8" width="8" height="8" />
            <rect x="56" y="8" width="8" height="8" />
            <rect x="8" y="96" width="8" height="8" />
            <rect x="56" y="96" width="8" height="8" />
          </g>
          {/* ============ K ============ x=384 */}
          <g transform="translate(384,44)">
            <rect x="0" y="0" width="24" height="112" />
            <rect x="48" y="0" width="24" height="24" />
            <rect x="32" y="16" width="24" height="24" />
            <rect x="16" y="32" width="24" height="24" />
            <rect x="16" y="48" width="24" height="20" />
            <rect x="32" y="64" width="24" height="24" />
            <rect x="48" y="80" width="24" height="32" />
          </g>
          {/* ============ N ============ x=536 */}
          <g transform="translate(536,44)">
            <rect x="0" y="0" width="24" height="112" />
            <rect x="48" y="0" width="24" height="112" />
            <rect x="16" y="16" width="24" height="32" />
            <rect x="24" y="40" width="24" height="32" />
            <rect x="32" y="64" width="24" height="32" />
          </g>
          {/* ============ G ============ x=688 */}
          <g transform="translate(688,44)">
            <rect x="16" y="0" width="56" height="24" />
            <rect x="0" y="16" width="24" height="80" />
            <rect x="16" y="88" width="56" height="24" />
            <rect x="48" y="56" width="24" height="56" />
            <rect x="40" y="56" width="32" height="20" />
            <rect x="8" y="8" width="8" height="8" />
            <rect x="8" y="96" width="8" height="8" />
          </g>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="200">
          <rect width="1024" height="200" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="512" y1="104" x2="512" y2="156" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
