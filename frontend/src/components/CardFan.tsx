import { useState, type CSSProperties, type ReactNode } from 'react';
import { Layers3 } from 'lucide-react';

const ROW_SIZE = 4;

export default function CardFan({ children, compact = false }: { children: ReactNode[]; compact?: boolean }) {
  const [scattered, setScattered] = useState(false);
  const rowCount = Math.ceil(children.length / ROW_SIZE);
  const remainingRows = [];
  let start = 0;

  for (let row = 0; row < rowCount; row++) {
    const size = Math.ceil((children.length - start) / (rowCount - row));
    const offset = start;
    remainingRows.push(children.slice(offset, offset + size).map((card, column) => {
      const distance = column - (size - 1) / 2;
      const scatter = [-12, 7, -3, 14][column];
      const style = {
        '--fan-angle': `${distance * 7}deg`,
        '--fan-drop': `${distance ** 2 * 13}px`,
        '--fan-stack': size - Math.floor(Math.abs(distance)),
        '--scatter-angle': `${scatter}deg`,
        '--scatter-drop': `${[19, 0, 30, 13][column]}px`,
        '--order': Math.min(offset + column, 8),
      } as CSSProperties;
      return <li key={offset + column} className="fan-slot" style={style}>{card}</li>;
    }));
    start += size;
  }

  return <div className={`card-deck ${compact ? 'card-deck-tools' : ''} ${scattered ? 'card-deck-scattered' : ''}`}>
    {children.length > 1 && <button type="button" className="rc-btn-ghost fan-toggle"
      aria-pressed={scattered} onClick={() => setScattered(value => !value)}>
      <Layers3 size={16} /> {scattered ? 'Fan cards' : 'Scatter cards'}
    </button>}
    {remainingRows.map((cards, index) => <ul key={index} className="fan-row">{cards}</ul>)}
  </div>;
}
