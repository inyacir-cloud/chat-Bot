import { HomeView } from "@/components/panel/home";
import { getOverview } from "@/lib/panel-data";

export default async function HomePage() {
  return <HomeView initial={await getOverview()} />;
}
