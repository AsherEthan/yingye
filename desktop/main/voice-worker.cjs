'use strict';
// 本地合成语音，单独一个进程：不卡界面，用完退出就释放内存。工作目录是语音包，引擎读不了中文路径，所以全用相对路径。
const { OfflineTts } = require('sherpa-onnx-node');
let tts, last = Promise.resolve();
// 一句一句来：模型只加载一次，也不会几句抢着算。
process.parentPort.on('message', ({ data }) => { last = last.then(() => speak(data)); });
async function speak({ id, text, sid, speed }) {
  try {
    tts ||= await OfflineTts.createAsync({
      model: {
        kokoro: { model: 'model.onnx', voices: 'voices.bin', tokens: 'tokens.txt', dataDir: 'espeak-ng-data', dictDir: 'dict', lexicon: 'lexicon-us-en.txt,lexicon-zh.txt' },
        numThreads: Math.max(2, Math.min(6, require('node:os').cpus().length >> 1)), provider: 'cpu', debug: 0
      },
      ruleFsts: 'phone-zh.fst,date-zh.fst,number-zh.fst', maxNumSentences: 1
    });
    const { samples, sampleRate } = await tts.generateAsync({ text, sid, speed, enableExternalBuffer: false });
    process.parentPort.postMessage({ id, samples: new Float32Array(samples), rate: sampleRate });
  } catch (error) { process.parentPort.postMessage({ id, error: error.message }); }
}
