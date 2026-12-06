import { groupChatSpeaker, groupChatTargets, type GroupChatMessage, type GroupChatRound } from "@/lib/group-chat";

const people = {
  lan: {
    name: "阿岚", avatar: "glasses", paper: "sage", title: "从大厂辞职，先接一个小单",
    identity: "做了六年产品运营，离职时给自己留了三个月生活费。习惯先看成本，把大决定缩成一个能验证的小动作。靠朋友介绍的一份手册整理单，第一次发现有人愿意为自己的手艺付钱。",
    excerpt: "我把头一个月的任务写得很小：接一份单子，交付，问对方还会不会找我。其他的问题等我做完再说。",
    hello: "大家好，我是阿岚。辞职后我接的第一单，是帮人整理一本手册。",
    replies: ["我当时把问题改成了‘这周能不能交付一份东西’。交完第一单以后，我才知道自己怕的是没有反馈。", "那份单子只够付半个月房租，但我把它算进了判断里。你那边有没有这种很小、但能对账的信号？", "我还会提前写下什么时候停。我当时定的是三个月，这样每个周一不用重新决定到底辞得对不对。"],
  },
  yu: {
    name: "林屿", avatar: "beanie", paper: "apricot", title: "把摄影留给周三晚上",
    identity: "在学校教书，曾想把摄影变成职业，也舍不得稳定的收入。后来固定周三晚上拍一条街，允许自己几周都没有好作品。常从具体的场景聊起。",
    excerpt: "那条街我绕了五个星期。到第六次，我终于不急着带回照片，可以在路边真的停下来待一会儿。",
    hello: "我是林屿。最近每周三下班，我都会带相机去同一条街转转。",
    replies: ["我最先空出来的是周三晚上。连着去了几次以后，我发现牵挂的是那条街下班后的光。", "我现在还有一张没发过的照片，每次翻到都喜欢。它没给我带来什么，却让我下周还想出门。", "下雨那周我也去了，只在便利店门口站了十分钟。先允许自己做这么一点点，我才没跟摄影闹掰。"],
  },
  man: {
    name: "小满", avatar: "headphones", paper: "mist", title: "用六周试了一次转行",
    identity: "曾在实验室做项目管理，转去做数据分析前借来真实的脱敏表格做了六周练习。喜欢把别人的建议问到可执行，留意谁会用手里的东西。",
    excerpt: "同事拿我的表去开了一次例会，回来删了我最得意的那一列。我后来改的两版，都比第一版更好用。",
    hello: "嗨，我叫小满。我试转行的时候，拿同事一张天天用的表练了六周。",
    replies: ["我那次向同事借了张每周都要更新的表，试着让它少填两列。她用哪一版，比我上完几节课更能说明问题。", "我会追问一下，谁能看见你做出来的东西？我第一次拿表去开会，十分钟就知道犯了哪两个错。", "我的六周里有两周完全白忙活。把做出来的东西早点交到别人手里，第三周就有机会改。"],
  },
  tang: {
    name: "唐禾", avatar: "scarf", paper: "clay", title: "停下来，重新学怎么算时间",
    identity: "离开了需要频繁出差的工作，回来照顾家人。下午只有四十分钟完整时间，先做得完一个小活，再慢慢接回需要专注的项目。说话直接，常问对方手边还有多少时间。",
    excerpt: "头两个月我只敢接四十分钟能完成的活。把门铃响了之后还能捡起来，也算进了工作需要的本事。",
    hello: "我是唐禾。前阵子照顾家人，我一天能留给自己的大概就四十分钟。",
    replies: ["我那时候每天只有四十分钟。通常我会先做被打断后还能捡起来的那一段，第二天也好续。", "我想知道你一周能握住几段时间。我以前漏算了来回切换的力气，事情一多，睡觉就先被我挤掉。", "我后来跟人约交付会多留一个下午。那点余地一有，我开始敢接回以前喜欢的工作了。"],
  },
  zhou: {
    name: "周也", avatar: "beret", paper: "apricot", title: "从自己的作品，做到五个人一起做",
    identity: "一个人维护了很久的手工工作室，后来把工作台打开，让朋友共同做一份小刊物。擅长在意见不同的时候，问对方还希望保住什么。",
    excerpt: "我们第一次只印了十二本。散场的时候，有个平时没说过话的人问我，下个月还能带一个朋友来吗？",
    hello: "我是周也。我跟朋友试着做过一期小刊物，第一次只印了十二本。",
    replies: ["我决定接着做，是因为第一次只印了十二本，还有人想下个月再来。有人回来以后，很多事就好开口了。", "我有时会先问能不能找一个熟人帮忙。一起收过一次摊，就知道下一次该在哪儿把手交给对方。", "我们那时约好每个人都能带走一份成品。等真有人拿起自己的那本，我才明白大家为什么一直做下去。"],
  },
  an: {
    name: "向安", avatar: "plain", paper: "mist", title: "被抢先后，把旧稿拿回来慢慢改",
    identity: "跟了两年的研究方向被别组先做出来，在原稿旁开了一份只记异常结果的笔记。习惯隔一段时间再看旧材料，愿意把暂时无解的部分留作问号。",
    excerpt: "我把没写进论文的图贴在墙上。三个月后回来看，觉得最有意思的是右下角那个我一直嫌它碍事的点。",
    hello: "向安。前几天翻回一张旧图，又开始琢磨右下角那个奇怪的小点。",
    replies: ["我把旧稿里那条解释不通的曲线留下了。隔几个月再看，唯一还让我想追下去的就是它。", "我有点在意那些你一直想弄明白、又没写进结果里的东西。我后来能接着做，靠的差不多都是这一类。", "我把几张图放了三个月，心情平了一些才拿回来。你手头也有可以先放一放的部分吗？"],
  },
} as const;

export type DemoPersonId = keyof typeof people;
export const demoPersonIds = Object.keys(people) as DemoPersonId[];
export const demoPeople = people;

const greetings: Partial<Record<DemoPersonId, Partial<Record<DemoPersonId, string>>>> = {
  yu: { lan: "阿岚，那本手册是你自己接的第一单啊。我是林屿，周三晚上一直留给拍照，还没想好要不要接活。" },
  man: { yu: "我叫小满。林屿，你每周都去同一条街，后来有没有哪一处跟第一眼看上去不一样？" },
  an: { man: "我是向安。小满你说练了六周，我有点好奇，那张表的同事后来用上你改的那版了吗？" },
};

const reactions: Partial<Record<DemoPersonId, Partial<Record<DemoPersonId, string>>>> = {
  lan: {
    yu: "林屿，你说你最先空出来的是一个晚上，我喜欢这个尺度。我当时给自己的是一周，先看看能不能交付一次。",
    man: "你说同事真的用她选的那一版，我的第一单也是这么确认的。别人愿不愿意再来找我，比我能说出几个理由实在。",
  },
  yu: {
    lan: "你说交完第一单才知道怕什么，我也有过这一下。连去了三个周三，我才发现哪怕没人看照片，我还是想去那条街。",
    man: "看到同事真的用起来，你心里就有数了吧。我给自己留了几个周三，过完才发现我下周还会想去拍。",
  },
  man: {
    lan: "阿岚，你那一周都花在哪儿了？要是我只有一周做一张表，可能头一天就去问同事最近哪一张填得最烦。",
    yu: "周三晚上能一直空下来很难。你如果那周忙，最短会出去拍多久？我做转行练习时也常常把一件事想得太大。",
  },
  tang: {
    lan: "你当时选了一周就交东西，我连完整的一个晚上都抢不出来。我会从四十分钟能交出去的那一小段开始算。",
    yu: "林屿，你的周三让我想到我下午那四十分钟。把固定的一段时间留给同一件事，我第二天才知道怎么接着做。",
    man: "我喜欢‘每天少填两列’这种做法。照顾家人的那段时间，有人替我省两次来回切换，我晚上就能多留一点力气。",
  },
};

type DemoSpeaker = DemoPersonId | "user";
export type DemoMessage = GroupChatMessage & { speaker: DemoSpeaker };
export type DemoMember = { id: DemoPersonId; identity: string };
type Attempt = { member: DemoPersonId; reason: string; outcome: string };
export type DemoRoom = {
  id: string;
  members: DemoMember[];
  started: boolean;
  messages: DemoMessage[];
  attempts: Attempt[];
};
type DemoPreparation = { room: DemoRoom; visibleLength: number };
export type DemoArchive = { rooms: DemoRoom[]; activeId?: string };
export type DemoState = DemoArchive & { round?: GroupChatRound; preparation?: DemoPreparation };

export function activeDemoRoom(state: DemoState) {
  return state.rooms.find(({ id }) => id === state.activeId);
}

export function replaceDemoRoom(state: DemoState, room: DemoRoom): DemoState {
  return { ...state, rooms: state.rooms.map((item) => item.id === room.id ? room : item) };
}

export function writeDemoIdentity(state: DemoState, roomId: string, animate: boolean): DemoState {
  const preparation = state.preparation;
  if (!preparation || preparation.room.id !== roomId) return state;
  const { room, visibleLength } = preparation;
  const next = room.members.find((member) => !member.identity);
  if (!next) return state;
  const { identity } = people[next.id];
  if (animate && visibleLength < identity.length) {
    return { ...state, preparation: { room, visibleLength: Math.min(visibleLength + 6, identity.length) } };
  }

  const members = room.members.map((member) => member.id === next.id ? { ...member, identity } : member);
  const updatedRoom = { ...room, members };
  if (members.every((member) => member.identity)) {
    return { rooms: [updatedRoom, ...state.rooms], activeId: room.id };
  }
  return { ...state, preparation: { room: updatedRoom, visibleLength: 0 } };
}

export function nextDemoSpeaker(room: DemoRoom, round: GroupChatRound) {
  const next = groupChatSpeaker(room, round);
  const member = room.members.find(({ id }) => id === next?.id);
  return next && member && { ...next, id: member.id };
}

export function interruptDemoRound(state: DemoState, outcome: string): DemoState {
  const room = activeDemoRoom(state);
  if (!room || !state.round) return state;
  const next = nextDemoSpeaker(room, state.round);
  const updated = next ? replaceDemoRoom(state, {
    ...room, attempts: [...room.attempts, { member: next.id, reason: next.reason, outcome }],
  }) : state;
  return { ...updated, round: undefined };
}

export function sendDemoMessage(state: DemoState, text: string, roundId: string, replyTo?: number): DemoState {
  const interrupted = interruptDemoRound(state, "你发了新消息，已中断");
  const room = activeDemoRoom(interrupted);
  if (!room?.started) return state;
  const targets = groupChatTargets({ members: room.members.map(({ id }) => ({ id, name: people[id].name })) }, text);
  const quoted = room.messages.find(({ id }) => id === replyTo);
  const message: DemoMessage = { id: room.messages.length + 1, speaker: "user", text, replyTo: quoted?.id };
  const updated = replaceDemoRoom(interrupted, { ...room, messages: [...room.messages, message] });
  return { ...updated, round: { id: roundId, targets: targets.length ? targets : undefined,
    preferred: quoted && quoted.speaker !== "user" ? quoted.speaker : undefined, tried: [] } };
}

export function stepDemoRound(state: DemoState, roundId: string): DemoState {
  const { round } = state;
  const room = activeDemoRoom(state);
  if (!room || round?.id !== roundId) return state;
  const next = nextDemoSpeaker(room, round);
  if (!next) return { ...state, round: undefined };

  const attempts = [...room.attempts, { member: next.id, reason: next.reason, outcome: "发了一条" }];
  const replies = people[next.id].replies;
  const spoken = room.messages.filter(({ speaker }) => speaker === next.id).length;
  const previous = room.messages.at(-1);
  const other = previous?.speaker !== "user" ? previous?.speaker : undefined;
  const greeting = other && greetings[next.id]?.[other];
  const reaction = other && previous?.text === people[other].replies[0] ? reactions[next.id]?.[other] : undefined;
  const message: DemoMessage = {
    id: room.messages.length + 1, speaker: next.id,
    work: { id: `demo:${room.messages.length + 1}`, reason: next.reason },
    text: round.introducing ? greeting || people[next.id].hello : reaction ?? replies[spoken % replies.length],
  };
  const updatedRoom = { ...room, attempts, messages: [...room.messages, message] };
  const continued = { ...round, tried: [...round.tried, next.id] };
  return {
    ...replaceDemoRoom(state, updatedRoom),
    round: nextDemoSpeaker(updatedRoom, continued) ? continued : undefined,
  };
}

export function readDemoArchive(storageKey: string): DemoArchive {
  try {
    const archive = JSON.parse(localStorage.getItem(storageKey) ?? "null") as DemoArchive | null;
    if (Array.isArray(archive?.rooms)) return { rooms: archive.rooms, activeId: archive.activeId };
  } catch { /* 浏览器可能禁用了本地存储。 */ }
  return { rooms: [] };
}
