import { chartImage } from '../../../../shared/conference/chart';
import type { SheetContent } from '../../../../shared/conference/draft';

/** The same picture as on the printed page. */
export function TrendChart({ trend }: { trend: SheetContent['trend'] }) {
  const { src, label } = chartImage(trend);
  return <img className="conf-chart" src={src} alt={label} draggable={false} />;
}
