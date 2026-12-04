const pointerTravel = .17;
const clickOffset = pointerTravel * .52;

// 用滚动距离给点击反馈、写完的批注和刚发出的消息留出停顿。
const openFrom = 1.006;
const noteAt = openFrom + clickOffset + .032;
const typingFrom = noteAt + .043;
const typingTo = typingFrom + .11;
const sendFrom = typingTo + .026;
const sentAt = sendFrom + clickOffset + .039;
const rewriteFrom = sentAt + .082;
const rewriteTo = rewriteFrom + .055;
const replyTo = rewriteTo + .069;

export const letterRevision = {
  addAnnotationAt: .991,
  openClick: [openFrom, openFrom + pointerTravel],
  noteAt,
  typingFrom,
  typingTo,
  sendClick: [sendFrom, sendFrom + pointerTravel],
  sentAt,
  messageEnd: sentAt + .026,
  clearSelectionAt: sentAt + .042,
  rewriteFrom,
  rewriteTo,
  replyFrom: rewriteTo + .01,
  replyTo,
  playbackEnd: replyTo + .031,
} as const;
