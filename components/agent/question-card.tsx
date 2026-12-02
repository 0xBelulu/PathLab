"use client";

import { useId, useState, type FormEventHandler, type ReactNode } from "react";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";

type QuestionCardProps = { title: string } & (
  | { answered: true; children?: ReactNode }
  | { answered?: false; alwaysOpen?: boolean; state: "idle" | "draft" | "staged"; status?: string;
      disabled: boolean; fields: ReactNode; actions: ReactNode; onSubmit: FormEventHandler<HTMLFormElement> }
);

export function AgentQuestionCard(props: QuestionCardProps) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const { title, answered } = props;
  const collapsible = !answered && !props.alwaysOpen;
  const status = answered ? "已提交" : props.status;
  const heading = <>
    <span className="conversation-question-row">
      <span className="icon-box"><Icon name={answered ? "check" : "question"} size={13} /></span>
      <span className="cq-name">留给你的问题</span>
      {status && <span className="cq-status" data-state={answered ? "answered" : props.state}><i />{status}</span>}
      {collapsible && <span className="expand-icon"><Icon name="chevron" size={12} /></span>}
    </span>
    <span className="cq-question">{title}</span>
  </>;

  if (answered) {
    return <section className="conversation-question" data-answered="true">
      <div className="conversation-question-head is-static">{heading}</div>
      {props.children}
    </section>;
  }

  const form = <form className="cq-form" aria-label={title} onSubmit={props.onSubmit}>
    <fieldset className="cq-fieldset" disabled={props.disabled}>{props.fields}</fieldset>
    <div className="cq-actions">{props.actions}</div>
  </form>;
  if (props.alwaysOpen) {
    return <section className="conversation-question" data-open="true" data-always-open="true">
      <div className="conversation-question-head is-static">{heading}</div>
      {form}
    </section>;
  }
  return <section className="conversation-question" data-open={open}>
    <button type="button" className="conversation-question-head" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen((was) => !was)}>{heading}</button>
    <Reveal open={open} id={panelId}>{form}</Reveal>
  </section>;
}

export function AgentQuestionFields({ title, options, multiple, choices, custom, maxLength = 500, onChoice, onCustom }: {
  title: string;
  options?: readonly string[];
  multiple?: boolean;
  choices: readonly string[];
  custom: string;
  maxLength?: number;
  onChoice?: (choice: string, checked: boolean) => void;
  onCustom?: (text: string) => void;
}) {
  const name = useId();
  return <>
    {options && <div className="cq-options">
      {options.map((option) => <label key={option} className="cq-option">
        <input type={multiple ? "checkbox" : "radio"} name={name} checked={choices.includes(option)}
          onChange={(event) => onChoice?.(option, event.target.checked)} />
        <span>{option}</span>
      </label>)}
    </div>}
    {onCustom && <textarea className="cq-custom" rows={options ? 1 : 2} maxLength={maxLength}
      placeholder={options ? "补充自己的回答" : "写下你的回答"} aria-label={options ? `自定义回答：${title}` : title}
      value={custom} onChange={(event) => onCustom(event.target.value)} />}
  </>;
}
