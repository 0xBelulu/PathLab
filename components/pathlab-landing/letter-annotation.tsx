import type { CSSProperties } from 'react';
import { Icon } from '@/components/ui/icons';
import { agentTiming } from './agent-reveal';
import panel from './agent-panel.module.css';
import GuideCursor from './guide-cursor';
import cursor from './guide-cursor.module.css';
import { letterRevision } from './letter-timing';
import s from './letter.module.css';

function annotationTiming(enter: number, exit: number) {
  return { '--enter': enter, '--exit': exit } as CSSProperties;
}

export default function LetterAnnotation({ comment }: { comment: string }) {
  const characters = Array.from(comment);
  const { addAnnotationAt, openClick, noteAt, typingFrom, typingTo, sendClick, sentAt } = letterRevision;
  const characterSpan = (typingTo - typingFrom) / characters.length;
  return <div className={s.annotation} aria-hidden="true">
    <div className={s.annotationStep} style={annotationTiming(addAnnotationAt, noteAt + .015)}>
      <span className={`${s.annotationChip} ${s.annotationAction} ${cursor.target}`} style={agentTiming(...openClick)} data-letter-annotation-open>
        <Icon name="comment" size={13} />添加批注<GuideCursor />
      </span>
    </div>
    <div className={`${s.annotationNote} ${s.annotationStep}`} style={annotationTiming(noteAt, sentAt + .008)} data-letter-annotation-note>
      <div className={s.annotationHeading}><Icon name="comment" size={13} />批注</div>
      <p className={s.annotationText}>
        {characters.map((character, index) => <span className={panel.fadeIn} style={agentTiming(typingFrom + index * characterSpan, typingFrom + (index + 1) * characterSpan)} key={index}>{character}</span>)}
      </p>
      <div className={s.annotationFoot}>
        <span className={`${s.annotationSend} ${s.annotationAction} ${cursor.target}`} style={agentTiming(...sendClick)} data-letter-annotation-send>
          发送<Icon name="send" size={13} /><GuideCursor />
        </span>
      </div>
    </div>
  </div>;
}
