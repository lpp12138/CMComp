export const profileTool = {
  name: "get_catalog_profile",
  description:
    "用本轮 web_catalog 或 discover_circles 返回的同一条 webId、day、space 核对 Circle.ms 公开详情。可补查作者、题材、社交和品书链接。unconfirmed 表示缺乏可核实的资料。品书链接需另核原帖。",
  inputSchema: {
    type: "object",
    properties: {
      webId: {
        type: "string",
        minLength: 1,
        maxLength: 20,
        pattern: "^[1-9][0-9]{0,19}$",
        description: "官网社团 ID，原样传入首位非零的十进制数字字符串，不传本地 ID",
      },
      day: { type: "integer", minimum: 1, maximum: 3 },
      space: {
        type: "string",
        minLength: 1,
        maxLength: 40,
        description: "原样传入目录摊位号，保留大小写、假名和 a/b 后缀",
      },
    },
    required: ["webId", "day", "space"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};
