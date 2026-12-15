declare module "*.yaml" {
  const text: string;
  export default text;
}

// 前端引用的图片：打包后得到文件的 URL
declare module "*.svg" {
  const url: string;
  export default url;
}
