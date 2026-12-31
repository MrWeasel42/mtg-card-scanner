// Live updates aren't used: the apps ask once a minute.
export class RealtimeClient { constructor() {} setAuth() {} channel() { throw new Error("not in this build"); } getChannels() { return []; } removeChannel() { return Promise.resolve("ok"); } removeAllChannels() { return Promise.resolve([]); } }
