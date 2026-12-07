import { ScreenState } from '../../components/shared/ScreenState';
export function AnalyzingMusic({ title, detail }: { title: string; detail: string }) {
  return <ScreenState inline loading title={title} detail={detail} />;
}
