import { checkReadiness } from "@/server/health/readiness";

export const dynamic = "force-dynamic";

function Status({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line py-3">
      <dt className="font-medium">{label}</dt>
      <dd className={ok ? "text-ok" : "text-bad"}>{detail}</dd>
    </div>
  );
}

// Placeholder until the Genie chat lands: it reports only what is really running.
export default async function Home() {
  const { checks } = await checkReadiness();
  const { ok, latencyMs } = checks.database;
  const { catalog } = checks;
  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-4xl font-semibold tracking-tight">Twiggy Genie</h1>
      <p className="mt-3 text-lg text-muted">Order food from any AI assistant, over MCP. Connect one at /mcp. The website’s own chat isn’t built yet.</p>
      <dl className="mt-10 border-t border-line">
        <Status label="Web server" ok detail="Running" />
        <Status label="Database" ok={ok} detail={ok ? `Connected, ${latencyMs} ms` : "Not ready. Run npm run db:setup, or see the server log."} />
        <Status label="Menu data" ok={catalog.ok} detail={catalog.ok ? `${catalog.dishes.toLocaleString("en-IN")} dishes` : "Not loaded"} />
      </dl>
    </main>
  );
}
