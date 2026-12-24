// 투명 배경의 누끼 PNG 를 macOS 내장 초해상도(VideoToolbox)로 4배 키운 뒤 정한 크기로 맞춰 PNG 로 쓴다.
// 초해상도는 불투명한 그림만 받으므로 흰 바탕에 얹은 색과 알파를 따로 키우고, 색에서 흰 바탕을 다시 걷어 낸다.
// 쓰는 법: upscale-cutout <출력폭> <출력높이> <입력.png> <출력.png> [<입력.png> <출력.png> …]
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}

/** 알파를 곱하지 않은 RGBA 8비트 그림 */
struct Raster {
    let width: Int
    let height: Int
    var bytes: [UInt8]
}

let args = CommandLine.arguments
guard args.count >= 5, args.count % 2 == 1, let outWidth = Int(args[1]), let outHeight = Int(args[2])
else { fail("쓰는 법: upscale-cutout <출력폭> <출력높이> <입력.png> <출력.png> …") }
let scale = 4
/** 이보다 옅은 화소는 비우고, 이보다 짙은 화소는 꽉 채운다. 키우면서 생긴 옅은 얼룩을 남기지 않는다 */
let clearBelow = 0.03
let solidAbove = 0.98
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CIContext(options: [.workingColorSpace: sRGB])

func load(_ path: String) -> Raster {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil), image.bitsPerPixel == 32,
          image.alphaInfo == .last, let data = image.dataProvider?.data as Data?
    else { fail("투명 배경 8비트 PNG 가 아니다: \(path)") }
    var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
    for y in 0..<image.height {
        for x in 0..<image.width * 4 { bytes[y * image.width * 4 + x] = data[y * image.bytesPerRow + x] }
    }
    return Raster(width: image.width, height: image.height, bytes: bytes)
}

func save(_ raster: Raster, _ path: String) {
    guard let provider = CGDataProvider(data: Data(raster.bytes) as CFData),
          let image = CGImage(width: raster.width, height: raster.height, bitsPerComponent: 8, bitsPerPixel: 32,
                              bytesPerRow: raster.width * 4, space: sRGB,
                              bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider,
                              decode: nil, shouldInterpolate: false, intent: .defaultIntent),
          let destination = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL,
                                                            UTType.png.identifier as CFString, 1, nil)
    else { fail("결과를 만들지 못했다: \(path)") }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { fail("결과를 쓰지 못했다: \(path)") }
}

func ciImage(_ raster: Raster) -> CIImage {
    CIImage(bitmapData: Data(raster.bytes), bytesPerRow: raster.width * 4,
            size: CGSize(width: raster.width, height: raster.height), format: .RGBA8, colorSpace: sRGB)
}

/** Lanczos 로 정한 크기에 맞춘다. 그림 끝 줄을 늘려 가장자리가 어두워지지 않게 한다 */
func resized(_ image: CIImage, _ width: Int, _ height: Int) -> Raster {
    guard let lanczos = CIFilter(name: "CILanczosScaleTransform") else { fail("크기 맞추기 필터가 없다") }
    let scaleY = Double(height) / image.extent.height
    lanczos.setValue(image.clampedToExtent(), forKey: kCIInputImageKey)
    lanczos.setValue(scaleY, forKey: kCIInputScaleKey)
    lanczos.setValue((Double(width) / image.extent.width) / scaleY, forKey: kCIInputAspectRatioKey)
    guard let output = lanczos.outputImage else { fail("크기를 맞추지 못했다") }
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    context.render(output, toBitmap: &bytes, rowBytes: width * 4,
                   bounds: CGRect(x: 0, y: 0, width: width, height: height), format: .RGBA8, colorSpace: sRGB)
    return Raster(width: width, height: height, bytes: bytes)
}

func onWhite(_ raster: Raster) -> Raster {
    var out = raster
    for i in stride(from: 0, to: out.bytes.count, by: 4) {
        let alpha = Int(raster.bytes[i + 3])
        for c in 0..<3 { out.bytes[i + c] = UInt8((Int(raster.bytes[i + c]) * alpha + 255 * (255 - alpha) + 127) / 255) }
        out.bytes[i + 3] = 255
    }
    return out
}

func alphaAsGray(_ raster: Raster) -> Raster {
    var out = raster
    for i in stride(from: 0, to: out.bytes.count, by: 4) {
        for c in 0..<3 { out.bytes[i + c] = raster.bytes[i + 3] }
        out.bytes[i + 3] = 255
    }
    return out
}

func makeBuffer(_ width: Int, _ height: Int, _ attributes: [String: Any], _ format: OSType) -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    let status = CVPixelBufferCreate(kCFAllocatorDefault, width, height, format, attributes as CFDictionary, &buffer)
    guard status == kCVReturnSuccess, let made = buffer else { fail("버퍼를 만들지 못했다 \(status)") }
    return made
}

let first = load(args[3])
guard let config = VTSuperResolutionScalerConfiguration(
    frameWidth: first.width, frameHeight: first.height, scaleFactor: scale, inputType: .image,
    usePrecomputedFlow: false, qualityPrioritization: .normal, revision: .revision1)
else { fail("설정을 만들지 못했다 (\(first.width)x\(first.height))") }
if config.configurationModelStatus != .ready {
    FileHandle.standardError.write("초해상도 모델을 받는다\n".data(using: .utf8)!)
    try await config.downloadConfigurationModel()
}
let formats = config.__frameSupportedPixelFormats.map { OSType($0.uint32Value) }
guard let format = formats.first(where: { $0 == kCVPixelFormatType_32BGRA }) ?? formats.first
else { fail("지원 화소 형식이 없다") }
let processor = VTFrameProcessor()
try processor.startSession(configuration: config)

func enlarged(_ raster: Raster) async -> Raster {
    let from = makeBuffer(raster.width, raster.height, config.sourcePixelBufferAttributes, format)
    let to = makeBuffer(raster.width * scale, raster.height * scale, config.destinationPixelBufferAttributes, format)
    context.render(ciImage(raster), to: from,
                   bounds: CGRect(x: 0, y: 0, width: raster.width, height: raster.height), colorSpace: sRGB)
    guard let sourceFrame = VTFrameProcessorFrame(buffer: from, presentationTimeStamp: .zero),
          let destinationFrame = VTFrameProcessorFrame(buffer: to, presentationTimeStamp: .zero),
          let parameters = VTSuperResolutionScalerParameters(
            sourceFrame: sourceFrame, previousFrame: nil, previousOutputFrame: nil, opticalFlow: nil,
            submissionMode: .random, destinationFrame: destinationFrame)
    else { fail("프레임을 만들지 못했다") }
    // 끝남 알림을 받는 쪽을 골라 부른다(Swift 기본 이름은 프레임 스트림 쪽으로 풀린다).
    let failure: Error? = await withCheckedContinuation { (continuation: CheckedContinuation<Error?, Never>) in
        processor.process(parameters: parameters, completionHandler: { _, error in continuation.resume(returning: error) })
    }
    if let failure { fail("처리 실패: \(failure)") }
    return resized(CIImage(cvPixelBuffer: to, options: [.colorSpace: sRGB]), outWidth, outHeight)
}

for index in stride(from: 3, to: args.count, by: 2) {
    let input = load(args[index])
    guard input.width == first.width, input.height == first.height else { fail("크기가 다르다: \(args[index])") }
    let white = onWhite(input)
    let color = await enlarged(white)
    let matte = await enlarged(alphaAsGray(input))
    var out = color
    for i in stride(from: 0, to: out.bytes.count, by: 4) {
        var alpha = Double(matte.bytes[i]) / 255
        if alpha < clearBelow { alpha = 0 }
        if alpha > solidAbove { alpha = 1 }
        for c in 0..<3 {
            let value = alpha == 0 ? 255 : (Double(color.bytes[i + c]) - 255 * (1 - alpha)) / alpha
            out.bytes[i + c] = UInt8(max(0, min(255, value)).rounded())
        }
        out.bytes[i + 3] = UInt8((alpha * 255).rounded())
    }
    save(out, args[index + 1])
}
processor.endSession()
