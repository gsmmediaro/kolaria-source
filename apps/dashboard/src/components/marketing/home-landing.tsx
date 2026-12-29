import Link from "next/link";

const PLANS = [
  {
    name: "Starter",
    price: "$100",
    period: "/month",
    detail: "2,000 AI answers / mo",
  },
  {
    name: "Growth",
    price: "$250",
    period: "/month",
    detail: "6,000 AI answers / mo",
    featured: true,
  },
  {
    name: "Scale",
    price: "$550",
    period: "/month",
    detail: "12,000 AI answers / mo",
  },
] as const;

export function HomeLanding() {
  return (
    <main className="min-h-screen bg-[#09090b] text-white">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <span className="text-lg font-semibold tracking-tight">Kolaria</span>
        <nav className="flex items-center gap-3 text-sm">
          <Link className="text-white/70 hover:text-white" href="/login">
            Log in
          </Link>
          <Link
            className="rounded-full bg-[#009eb0] px-4 py-2 font-medium text-white"
            href="/signup"
          >
            Get started
          </Link>
        </nav>
      </header>
      <section className="mx-auto flex w-full max-w-3xl flex-col items-center px-6 pt-20 pb-16 text-center">
        <p className="text-sm font-medium text-[#7dd3e0]">
          ChatGPT, Claude, Gemini, Perplexity
        </p>
        <h1 className="mt-4 text-5xl font-semibold tracking-tight text-balance">
          Your next customer is asking AI.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-white/70">
          Kolaria asks the engines the questions your buyers ask. You see
          whether you come up, who comes up instead, and what to write about it.
        </p>
        <div className="mt-8 flex gap-3">
          <Link
            className="rounded-full bg-[#009eb0] px-6 py-3 font-medium"
            href="/signup"
          >
            Start tracking
          </Link>
          <Link
            className="rounded-full border border-white/15 px-6 py-3 text-white/80"
            href="/login"
          >
            Log in
          </Link>
        </div>
      </section>
      <section className="mx-auto grid w-full max-w-5xl gap-4 px-6 pb-24 md:grid-cols-3">
        {PLANS.map((plan) => (
          <article
            className={
              "featured" in plan && plan.featured
                ? "rounded-2xl border border-[#009eb0] bg-[#009eb0]/10 p-6"
                : "rounded-2xl border border-white/10 p-6"
            }
            key={plan.name}
          >
            <h2 className="text-lg font-medium">{plan.name}</h2>
            <p className="mt-3 text-3xl font-semibold">
              {plan.price}
              <span className="text-base font-normal text-white/50">
                {plan.period}
              </span>
            </p>
            <p className="mt-2 text-sm text-white/60">{plan.detail}</p>
            <p className="mt-4 text-sm text-white/50">ZDR available (+20%)</p>
            <Link
              className="mt-6 inline-block text-sm font-medium text-[#7dd3e0]"
              href="/signup"
            >
              Get started
            </Link>
          </article>
        ))}
      </section>
    </main>
  );
}
