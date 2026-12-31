import { useRef } from 'react';

export type Tool = 'receipt' | 'cards' | 'bills' | 'simulation' | 'accounts';

const tools: { id: Tool; icon: string; title: string; description: string; tone: string }[] = [
  {
    id: 'receipt',
    icon: '▧',
    title: 'Foto de notinha',
    description: 'Registre um gasto pela foto',
    tone: 'rose',
  },
  {
    id: 'cards',
    icon: '▤',
    title: 'Cartões de crédito',
    description: 'Compras, parcelas e faturas',
    tone: 'teal',
  },
  {
    id: 'bills',
    icon: '▣',
    title: 'Boletos e contas',
    description: 'Vencimentos e pagamentos',
    tone: 'sand',
  },
  {
    id: 'simulation',
    icon: '◇',
    title: 'Simular compra',
    description: 'Planeje antes de gastar',
    tone: 'violet',
  },
  {
    id: 'accounts',
    icon: '↗',
    title: 'Contas e lançamentos',
    description: 'Saldos, entradas e saídas',
    tone: 'sage',
  },
];

export default function ToolCarousel({
  active,
  onSelect,
}: {
  active: Tool | null;
  onSelect: (tool: Tool | null) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);

  function move(direction: -1 | 1) {
    rail.current?.scrollBy({ left: direction * 280, behavior: 'smooth' });
  }

  return (
    <div className="tool-carousel">
      <button
        className="tool-arrow"
        type="button"
        aria-label="Ver opções anteriores"
        onClick={() => move(-1)}
      >
        ‹
      </button>
      <div className="tool-rail" ref={rail} aria-label="Ferramentas financeiras">
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={`tool-card tool-card--${tool.tone} ${active === tool.id ? 'is-active' : ''}`}
            aria-expanded={active === tool.id}
            aria-controls={active === tool.id ? 'tool-content' : undefined}
            onClick={() => onSelect(active === tool.id ? null : tool.id)}
          >
            <span className="tool-card-icon" aria-hidden="true">
              {tool.icon}
            </span>
            <span className="tool-card-title">{tool.title}</span>
            <span className="tool-card-description">{tool.description}</span>
            <span className="tool-card-link">
              {active === tool.id ? 'Fechar' : 'Abrir'} <span aria-hidden="true">↗</span>
            </span>
          </button>
        ))}
      </div>
      <button
        className="tool-arrow"
        type="button"
        aria-label="Ver próximas opções"
        onClick={() => move(1)}
      >
        ›
      </button>
    </div>
  );
}
