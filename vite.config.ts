import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    // 排行榜接口同源代理到手势服务的控制面板端口（dev-all.mjs 会自动同步实际端口）
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.VITE_LEADERBOARD_API_PORT ?? 8766}`,
        changeOrigin: true,
      },
    },
    watch: {
      // 训练数据/素材与 SQLite 数据库文件量很大，忽略后避免 Vite 文件监听拖慢开发服务器
      ignored: [
        '**/手势识别项目/**',
        '**/gesture/**',
        '**/data/**',
        '**/logs/**',
        '**/build/**',
        '**/dist/**',
        '**/*.zip',
      ],
    },
  },
});
