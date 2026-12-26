export const savedTool = {
  name: "list_saved_menus",
  description:
    "批量读取个人库或队伍已保存的品书和社交链接，不联网。默认仅有原帖或图片的摊位。指定 ids 或 missing=true 时也返回无品书摊位。所有条件取交集，传 offset=nextOffset 续查。hasImage 为真但无 imageUrl 表示有图片但没有可分享链接。已保存不代表已核实。查询新帖用 preview_menus。",
  inputSchema: {
    type: "object",
    properties: {
      ids: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: { type: "string", minLength: 1, maxLength: 200 },
        description: "本地摊位 ID，按输入顺序去重，不接受官网 webId 代替",
      },
      day: { type: "integer", minimum: 1, maximum: 3 },
      color: { type: "integer", minimum: 1, maximum: 18 },
      marked: { type: "boolean", description: "限定星标状态" },
      priority: {
        type: "integer",
        minimum: 0,
        maximum: 1,
        description: "1 优先前往，0 非优先",
      },
      missing: { type: "boolean", description: "true 仅缺图，false 仅有图" },
      hasMenu: {
        type: "boolean",
        description:
          "是否有原帖或图片。只找有原帖但缺图的摊位传 true 和 missing=true",
      },
      limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
      offset: { type: "integer", minimum: 0, default: 0 },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
