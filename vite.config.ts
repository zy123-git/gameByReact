import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    watch: {
      // 训练数据/素材目录文件量很大，忽略后避免 Vite 文件监听拖慢开发服务器
      ignored: [
        '**/手势识别项目/**',
        '**/gesture/**',
        '**/logs/**',
        '**/build/**',
        '**/dist/**',
        '**/*.zip',
      ],
    },
  },
});
