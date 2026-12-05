"use client";

import { ShareDialog } from "@/components/shares/canvas-preview-dialog";

type QaItem = {
  question: string;
  answer: string;
};

type QaSection = {
  title: string;
  items: readonly QaItem[];
};

const qaSections: readonly QaSection[] = [
  {
    title: "费用与额度",
    items: [
      {
        question: "输入框下面的「约 ¥0.xx」是什么意思？会向我收费吗？",
        answer: "不会向你收费。PathLab 公开体验版免费使用，「约 ¥0.xx」只是按模型官方公开定价估算的本次推理算力成本（由项目方承担），方便你直观了解每次探索的资源消耗。",
      },
      {
        question: "右上角的「额度 %」是什么？用完了怎么办？",
        answer: "每个登录账号每天都有一份独立的免费每日额度（默认对应 ¥3 的 DeepSeek Flash 模型预算），每天北京时间 00:00 自动重置为 100%。额度用完后，当前账号会暂停发起新探索或继续请求，次日零点恢复；已保存的画布、对话、收藏和地图随时可以查看。",
      },
    ],
  },
  {
    title: "隐私与数据去向",
    items: [
      {
        question: "我写的内容保存在哪里？其他人能看到吗？",
        answer: "你的探索、对话、收藏和浏览记录按账号保存在云端数据库（Cloudflare D1）和本机浏览器缓存（IndexedDB）中，默认仅你本人登录后可见。",
      },
      {
        question: "我的输入会传给哪些外部服务？管理后台会看到对话吗？",
        answer: "发起探索时，当前探索上下文会发送给所选大模型接口（如 DeepSeek API）用于推理回复，AI 提炼的搜索关键词（不包含你的账号或个人身份信息）会发往知乎开放平台接口检索公开内容。管理后台只统计调用次数、Token 汇总与不含对话正文的断连排障元数据，不查看具体对话内容。为安全起见，请勿在对话中输入密码、身份证号或联系方式等敏感信息。",
      },
      {
        question: "小山会怎么使用采访里的回答？",
        answer: "采访和推荐按账号保存在云端。采访时会将相关回答发送给你选用的模型，用于追问和生成推荐。其中的 DeepSeek Flash 调用计入同一份账号每日额度。从「下一站」确认出发时，只有题目本身会进入探索。点「重新寻找」并确认，可以清空采访记录和推荐。",
      },
      {
        question: "写给作者的消息会保存在哪里？",
        answer: "提交请教后，本轮对话、引用和生成的草稿会按账号保存在云端。未发送的输入和草稿手改暂留当前工作台，随下一轮提交保存。你可以复制草稿，自己决定是否联系作者。",
      },
      {
        question: "如何管理公开分享或删除探索记录？",
        answer: "主动点击「分享探索」才会生成免登录的只读快照链接。「工作室」里的收藏和浏览记录仅自己可见。你可以在「更多 → 分享管理」随时撤销链接。在「管理记录」或地图中删除探索时，本机与云端的探索、作者请教、浏览记录和公开链接会一并清除。",
      },
    ],
  },
  {
    title: "探索与使用",
    items: [
      {
        question: "小山是谁？人物卡片上的昵称和头像代表原作者吗？",
        answer: "小山（基于刘看山形象）是 PathLab 的 AI 探索搭档，负责去知乎检索真实经历、筛除广告与空泛建议并整理成画布。卡片上的短昵称（如「阿舟」）是为了阅读方便生成的代称，头像是预先绘制的插画；点进详情页即可查看知乎原作者署名与原文链接，内容以来源实际交代的为准，未提及的后续会如实留白。",
      },
      {
        question: "画布上的勾选、小实验和「暂存」怎么配合使用？",
        answer: "勾选 Thought 里的方向、作答问题或试调小实验滑块，都会先停留在本地，不会立即发出。点击「暂存…」后，内容会收进输入框上方的「本次发送」清单，你可以一次暂存多项，再附上一两句话一并发送开启下一轮。",
      },
      {
        question: "为什么一轮探索通常需要一两分钟？断网时还能打开吗？",
        answer: "小山会围绕你的处境多路检索知乎、逐篇细读原文并核对事实边界，再把卡片整理到画布上。右侧「探索对话」可以查看实时进展。本机已有的探索与收藏可以离线浏览，打开人物详情产生的浏览记录会在联网后同步。",
      },
    ],
  },
];

export function QaDialog({ onClose }: { onClose: () => void }) {
  return (
    <ShareDialog
      title="常见问题与隐私"
      subtitle="计费口径、每日额度、隐私边界与使用说明"
      closeLabel="关闭常见问题"
      onClose={onClose}
    >
      <div className="qa-dialog-content">
        {qaSections.map((section) => (
          <section key={section.title} className="qa-section">
            <h3 className="qa-section-title">{section.title}</h3>
            <ul className="qa-list">
              {section.items.map((item) => (
                <li key={item.question} className="qa-card">
                  <h4>{item.question}</h4>
                  <p>{item.answer}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </ShareDialog>
  );
}
