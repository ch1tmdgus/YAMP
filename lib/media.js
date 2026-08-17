const { spawn } = require('child_process');

function getDuration(filePath) {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath
    ]);
    let out = '';
    let err = '';
    ffprobe.stdout.on('data', (d) => (out += d.toString()));
    ffprobe.stderr.on('data', (d) => (err += d.toString()));
    ffprobe.on('close', () => {
      const val = parseFloat(out.trim());
      if (!isNaN(val)) resolve(val);
      else reject(new Error(err || 'ffprobe 실패'));
    });
    ffprobe.on('error', reject);
  });
}

function generateThumbnail(filePath, outPath, duration) {
  return new Promise((resolve, reject) => {
    const seek = duration && duration > 4 ? Math.min(duration * 0.15, 60) : 0.5;
    const ffmpeg = spawn('ffmpeg', [
      '-y',
      '-ss', String(seek),
      '-i', filePath,
      '-frames:v', '1',
      '-vf', "scale=480:-2",
      '-q:v', '4',
      outPath
    ]);
    let err = '';
    ffmpeg.stderr.on('data', (d) => (err += d.toString()));
    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(err || 'ffmpeg 실패'));
    });
    ffmpeg.on('error', reject);
  });
}

module.exports = { getDuration, generateThumbnail };
