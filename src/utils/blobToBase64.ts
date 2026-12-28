/** 파일 내용을 base64 글자로(앞의 data:… 표시는 뺌) */
export const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('PDF를 읽지 못했어요.'));
  reader.readAsDataURL(blob);
});
