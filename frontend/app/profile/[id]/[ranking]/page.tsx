import { notFound } from "next/navigation";
import { rankingType } from "@/app/services/url";
import ProfileRanking from "./client";

type Props = { params: Promise<{ id: string; ranking: string }> };

export default async function ProfileRankingPage({ params }: Props) {
  const { id, ranking } = await params;
  const type = rankingType(ranking);
  if (!type) notFound();
  return <ProfileRanking id={id} type={type}/>;
}
