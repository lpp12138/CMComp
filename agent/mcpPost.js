export const postTool = {
  name: "verify_menu_post",
  description:
    "只读核对已找到的 X/Twitter 或 Bluesky 品书原帖，无需模型密钥。传入真实原帖链接，已有本地摊位可传 id 核对账号、日期和摊位。status=hit 表示已关联作者明确发布本届品书，可直接报告。postVerified 仅表明读到原帖，不代表看过图中商品。禁止猜测链接。",
  inputSchema: {
    type: "object",
    properties: {
      url: {
        type: "string",
        format: "uri",
        minLength: 1,
        maxLength: 2048,
        description:
          "X 的 /账号/status/数字 或 bsky.app/profile/账号/post/编号 原帖网址",
      },
      id: {
        type: "string",
        minLength: 1,
        description: "可选的 CMComp 本地摊位 ID",
      },
    },
    required: ["url"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};
