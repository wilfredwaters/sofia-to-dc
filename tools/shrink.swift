// Shrinks photos and cuts clips. Writes no metadata, so no GPS leaks.
//
//   shrink still <in> <out.jpg> <longest side, px> <quality 0-1>
//   shrink clip <in> <out.mp4> <longest side, px> <megabits a second> <sound gain> <start> <seconds>
//   shrink frame <in.mp4> <out.jpg> <longest side, px> <quality 0-1>
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

let FRAMES = 30.0
let SOUND: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 128000]
let RAW_SOUND: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2]

func save(_ image: CGImage, _ out: URL, _ quality: Double) {
    let file = CGImageDestinationCreateWithURL(out as CFURL, UTType.jpeg.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    precondition(CGImageDestinationFinalize(file), "could not write \(out.path)")
}

func still(_ from: URL, _ px: Int) -> CGImage {
    let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: px]
    return CGImageSourceCreateThumbnailAtIndex(CGImageSourceCreateWithURL(from as CFURL, nil)!, 0, options as CFDictionary)!
}

func frame(_ from: URL, _ px: Int) throws -> CGImage {
    let maker = AVAssetImageGenerator(asset: AVURLAsset(url: from))
    maker.appliesPreferredTrackTransform = true
    maker.maximumSize = CGSize(width: px, height: px)
    return try maker.copyCGImage(at: .zero, actualTime: nil)
}

func clip(_ from: URL, _ out: URL, _ px: Double, _ megabits: Double, _ gain: Double, _ start: Double, _ seconds: Double) throws {
    let asset = AVURLAsset(url: from), track = asset.tracks(withMediaType: .video)[0], size = track.naturalSize
    let scale = min(1, px / max(size.width, size.height))
    func even(_ v: Double) -> Int { Int(v * scale / 2) * 2 }

    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: 600), duration: CMTime(seconds: seconds, preferredTimescale: 600))
    let source = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    reader.add(source)

    let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let target = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: even(size.width), AVVideoHeightKey: even(size.height),
        AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: megabits * 1e6, AVVideoExpectedSourceFrameRateKey: FRAMES,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]])
    target.transform = track.preferredTransform
    writer.add(target)

    var lanes: [(AVAssetReaderOutput, AVAssetWriterInput)] = [(source, target)]
    let sounds = asset.tracks(withMediaType: .audio)
    if !sounds.isEmpty {
        let heard = AVAssetReaderAudioMixOutput(audioTracks: [sounds[0]], audioSettings: RAW_SOUND)
        let louder = AVMutableAudioMixInputParameters(track: sounds[0]), mix = AVMutableAudioMix()
        louder.setVolume(Float(gain), at: .zero)
        mix.inputParameters = [louder]
        heard.audioMix = mix
        let written = AVAssetWriterInput(mediaType: .audio, outputSettings: SOUND)
        reader.add(heard)
        writer.add(written)
        lanes.append((heard, written))
    }

    precondition(reader.startReading() && writer.startWriting(), "could not read \(from.path)")
    writer.startSession(atSourceTime: reader.timeRange.start)
    // Picture and sound are copied side by side: the writer wants them interleaved.
    let copied = DispatchGroup(), done = DispatchSemaphore(value: 0)
    for (output, input) in lanes {
        copied.enter()
        input.requestMediaDataWhenReady(on: DispatchQueue(label: "lane")) {
            while input.isReadyForMoreMediaData {
                if let sample = output.copyNextSampleBuffer() { input.append(sample); continue }
                input.markAsFinished()
                copied.leave()
                return
            }
        }
    }
    copied.wait()
    writer.finishWriting { done.signal() }
    done.wait()
    precondition(writer.status == .completed, "could not write \(out.path): \(String(describing: writer.error))")
}

let a = CommandLine.arguments, from = URL(fileURLWithPath: a[2]), out = URL(fileURLWithPath: a[3]), px = Int(a[4])!
switch a[1] {
case "still": save(still(from, px), out, Double(a[5])!)
case "frame": save(try frame(from, px), out, Double(a[5])!)
case "clip": try clip(from, out, Double(px), Double(a[5])!, Double(a[6])!, Double(a[7])!, Double(a[8])!)
default: fatalError("still, frame or clip")
}
