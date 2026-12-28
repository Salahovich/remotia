/** A phone on its side is a camera: a lens, and the light that says it is on. */
export function Logo({ live }: { live: boolean }) {
  return (
    <svg className="logo" viewBox="0 0 46 28" width={28} height={17} aria-hidden>
      <path
        fillRule="evenodd"
        d="M8 0h30a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8zm8 5a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"
      />
      <circle cx="16" cy="14" r="4" />
      <circle className="logo-light" data-live={live || undefined} cx="37" cy="9" r="3.6" />
    </svg>
  )
}
