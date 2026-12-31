
export default function Home() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#101010] px-6 text-white">
      <div className="flex flex-col items-center text-center">
        <p className="mb-8 text-xs font-medium uppercase tracking-[0.45em] text-white/40">
          SKS Groups
        </p>

        <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
          DREAMWALK
        </h1>

        <div className="my-7 h-px w-12 bg-white/30" />

        <p className="text-sm tracking-wide text-white/50 sm:text-base">
          Architectural visualization, reimagined.
        </p>
      </div>

      <footer className="absolute bottom-8 text-[10px] tracking-[0.2em] text-white/25">
        © {new Date().getFullYear()} SKS GROUPS
      </footer>
    </main>
  );
}
