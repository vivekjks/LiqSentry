import { Dashboard } from "@/components/dashboard";
import { getDashboardSnapshot } from "@/lib/score";

export const dynamic = "force-dynamic";

export default async function Home() {
  const snapshot = await getDashboardSnapshot();

  return <Dashboard initialSnapshot={snapshot} />;
}
