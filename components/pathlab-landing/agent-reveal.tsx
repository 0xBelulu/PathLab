import type { CSSProperties, ReactNode } from 'react';
import panel from './agent-panel.module.css';
import GuideCursor from './guide-cursor';
import cursor from './guide-cursor.module.css';

export function agentTiming(from: number, to: number) {
  return { '--from': from, '--span': to - from } as CSSProperties;
}

export function AgentOptions({ options, chosen, click }: {
  options: readonly string[];
  chosen: number;
  click: readonly [from: number, to: number];
}) {
  const clickTiming = agentTiming(...click);
  return <div className={panel.options}>
    {options.map((option, index) => {
      const picked = index === chosen;
      return <span
        key={option}
        className={picked ? `${panel.option} ${cursor.target}` : panel.option}
        data-chosen={picked ? '' : undefined}
        style={picked ? clickTiming : undefined}
      >
        {option}{picked && <GuideCursor />}
      </span>;
    })}
  </div>;
}

export function AgentReveal({ from, to, output = false, dismiss = false, children }: {
  from: number;
  to: number;
  output?: boolean;
  dismiss?: boolean;
  children: ReactNode;
}) {
  return <div className={panel.reveal} data-output={output || undefined} data-dismiss={dismiss || undefined} style={agentTiming(from, to)}>
    <div>{children}</div>
  </div>;
}

export function AgentReply({ from, to, lines }: {
  from: number;
  to: number;
  lines: readonly { lead?: string; text: string }[];
}) {
  // 长段落多留一点出字时间，段与段之间保留短暂停顿。
  const lengths = lines.map(({ lead, text }) => (lead?.length ?? 0) + text.length + 12);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let start = from;

  return <div className={`${panel.msg} ${panel.reply}`}>
    {lines.map(({ lead, text }, index) => {
      const duration = (to - from) * lengths[index] / total;
      const lineStart = start;
      start += duration;
      return <AgentReveal key={text} from={lineStart} to={lineStart + duration * .9} output>
        <p>{lead && <strong>{lead}</strong>}{text}</p>
      </AgentReveal>;
    })}
  </div>;
}
