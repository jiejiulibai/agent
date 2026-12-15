'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const STAGES = [
  { href: '/', label: '阶段 1', hint: '流式工具助手' },
  { href: '/stage2', label: '阶段 2', hint: '带引用 RAG' },
  { href: '/stage3', label: '阶段 3', hint: 'HITL Agent' },
  { href: '/stage4', label: '阶段 4', hint: '多 Agent · 评测' },
];

export function StageNav() {
  const pathname = usePathname();

  return (
    <nav className="stage-nav" aria-label="阶段导航">
      <div className="stage-nav-inner">
        <span className="stage-nav-title">作品路线</span>
        <div className="stage-nav-links">
          {STAGES.map(stage => {
            const active = pathname === stage.href;
            return (
              <Link
                key={stage.href}
                href={stage.href}
                className={active ? 'stage-link active' : 'stage-link'}
                aria-current={active ? 'page' : undefined}
              >
                <strong>{stage.label}</strong>
                <span>{stage.hint}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
