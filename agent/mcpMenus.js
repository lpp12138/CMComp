// External assistants page through previews. In-app chat has its own
// confirmation and progress UI for the writable tool of the same name.
export const groupMenuTool = {
  name: "find_group_menus",
  description:
    "按组联网查找星标社团本届品书，只读。{} 查全部星标，多个筛选取交集。只查已保存资料用 list_saved_menus。保持筛选并传 offset=nextOffset 续查，null 表示最后一页。totals 只统计本页，hit 直接报告，finding=post 为作者原帖，image 为视觉证据，多页按社团合并。review 才需补核，empty 本次未找到，incomplete 未完成。勿断言未发布。",
  inputSchema: {
    type: "object",
    properties: {
      allMarked: {
        type: "boolean",
        description: "查全部星标可传 true，也可省略",
      },
      source: {
        type: "string",
        enum: ["circle", "local"],
        description: "只查 Circle.ms 关联收藏或只查手动标星，默认两者都查",
      },
      day: { type: "integer", minimum: 1, maximum: 3 },
      color: { type: "integer", minimum: 1, maximum: 18 },
      priority: {
        type: "integer",
        minimum: 1,
        maximum: 1,
        description: "优先前往传 1",
      },
      missing: { type: "boolean", description: "只查缺图，含已有原帖但无图片" },
      mode: {
        type: "string",
        enum: ["auto", "reader", "tools"],
        description:
          "默认 auto 批量查找。reader 只从社交主页找候选，可由模型核对。tools 用原生客户端已配置的视觉模型逐社团检查配图，较慢，建议 limit=1",
      },
      offset: { type: "integer", minimum: 0, default: 0 },
      limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};
