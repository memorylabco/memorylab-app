export type TopicLike = { id: string; title?: unknown; parentId?: unknown };

/** Each topic's path: the titles of its parents, top first, then its own. */
export function topicPaths(topics: TopicLike[]): Map<string, string[]> {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const path = (topic: TopicLike) => {
    const titles = [String(topic.title ?? '')];
    const seen = new Set([topic.id]);
    let parent = byId.get(topic.parentId as string);
    while (parent && !seen.has(parent.id)) {
      titles.unshift(String(parent.title ?? ''));
      seen.add(parent.id);
      parent = byId.get(parent.parentId as string);
    }
    return titles;
  };
  return new Map(topics.map((topic) => [topic.id, path(topic)]));
}
