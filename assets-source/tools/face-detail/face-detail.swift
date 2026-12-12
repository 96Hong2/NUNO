// 사진에서 얼굴 둘레 사각을 잘라 macOS 내장 초해상도(VideoToolbox)로 4배 키운 뒤 고정 크기 JPEG 로 쓴다.
// 결과를 자른 크기로 다시 줄여 자른 원본과 견준 PSNR(dB)을 함께 출력한다. 얼굴이 달라지지 않았는지 보는 값이다.
// 쓰는 법: face-detail <입력> <출력.jpg> <x> <y> <폭> <높이> <출력폭> <출력높이> <JPEG 품질>
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
guard args.count == 10, let cropX = Int(args[3]), let cropY = Int(args[4]), let cropWidth = Int(args[5]),
      let cropHeight = Int(args[6]), let outWidth = Int(args[7]), let outHeight = Int(args[8]),
      let quality = Double(args[9])
else { fail("쓰는 법: face-detail <입력> <출력.jpg> <x> <y> <폭> <높이> <출력폭> <출력높이> <JPEG 품질>") }
guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let whole = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let input = whole.cropping(to: CGRect(x: cropX, y: cropY, width: cropWidth, height: cropHeight))
else { fail("입력을 읽지 못했다") }
let scale = 4
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

guard let config = VTSuperResolutionScalerConfiguration(
    frameWidth: cropWidth, frameHeight: cropHeight, scaleFactor: scale, inputType: .image,
    usePrecomputedFlow: false, qualityPrioritization: .normal, revision: .revision1)
else { fail("설정을 만들지 못했다 (\(cropWidth)x\(cropHeight))") }
if config.configurationModelStatus != .ready {
    FileHandle.standardError.write("초해상도 모델을 받는다\n".data(using: .utf8)!)
    try await config.downloadConfigurationModel()
}

func makeBuffer(_ width: Int, _ height: Int, _ attributes: [String: Any], _ format: OSType) -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    let status = CVPixelBufferCreate(kCFAllocatorDefault, width, height, format, attributes as CFDictionary, &buffer)
    guard status == kCVReturnSuccess, let made = buffer else { fail("버퍼를 만들지 못했다 \(status)") }
    return made
}

let formats = config.__frameSupportedPixelFormats.map { OSType($0.uint32Value) }
guard let format = formats.first(where: { $0 == kCVPixelFormatType_32BGRA }) ?? formats.first
else { fail("지원 화소 형식이 없다") }
let sourceBuffer = makeBuffer(cropWidth, cropHeight, config.sourcePixelBufferAttributes, format)
let destinationBuffer = makeBuffer(cropWidth * scale, cropHeight * scale, config.destinationPixelBufferAttributes, format)

let context = CIContext(options: [.workingColorSpace: sRGB])
context.render(CIImage(cgImage: input), to: sourceBuffer,
               bounds: CGRect(x: 0, y: 0, width: cropWidth, height: cropHeight), colorSpace: sRGB)

guard let sourceFrame = VTFrameProcessorFrame(buffer: sourceBuffer, presentationTimeStamp: .zero),
      let destinationFrame = VTFrameProcessorFrame(buffer: destinationBuffer, presentationTimeStamp: .zero),
      let parameters = VTSuperResolutionScalerParameters(
        sourceFrame: sourceFrame, previousFrame: nil, previousOutputFrame: nil, opticalFlow: nil,
        submissionMode: .random, destinationFrame: destinationFrame)
else { fail("프레임을 만들지 못했다") }

let processor = VTFrameProcessor()
try processor.startSession(configuration: config)
// 끝남 알림을 받는 쪽을 골라 부른다(Swift 기본 이름은 프레임 스트림 쪽으로 풀린다).
let failure: Error? = await withCheckedContinuation { (continuation: CheckedContinuation<Error?, Never>) in
    processor.process(parameters: parameters, completionHandler: { _, error in continuation.resume(returning: error) })
}
if let failure { fail("처리 실패: \(failure)") }
processor.endSession()

/** Lanczos 로 정한 크기에 맞춘다. 가로세로 배율이 조금 달라도 된다 */
func resized(_ image: CIImage, _ width: Int, _ height: Int) -> CIImage {
    guard let lanczos = CIFilter(name: "CILanczosScaleTransform") else { fail("크기 맞추기 필터가 없다") }
    let scaleY = Double(height) / image.extent.height
    lanczos.setValue(image, forKey: kCIInputImageKey)
    lanczos.setValue(scaleY, forKey: kCIInputScaleKey)
    lanczos.setValue((Double(width) / image.extent.width) / scaleY, forKey: kCIInputAspectRatioKey)
    guard let output = lanczos.outputImage else { fail("크기를 맞추지 못했다") }
    return output.cropped(to: CGRect(x: 0, y: 0, width: width, height: height))
}

func pixels(_ image: CIImage, _ width: Int, _ height: Int) -> [UInt8] {
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    context.render(image, toBitmap: &bytes, rowBytes: width * 4,
                   bounds: CGRect(x: 0, y: 0, width: width, height: height), format: .RGBA8, colorSpace: sRGB)
    return bytes
}

// 사진마다 얼굴 크기가 달라 4배 결과의 크기도 다르다. 앱에 넣는 그림은 같은 크기로 맞춘다.
let upscaled = CIImage(cvPixelBuffer: destinationBuffer, options: [.colorSpace: sRGB])
let fitted = resized(upscaled, outWidth, outHeight)
guard let result = context.createCGImage(fitted, from: CGRect(x: 0, y: 0, width: outWidth, height: outHeight),
                                         format: .RGBA8, colorSpace: sRGB),
      let destination = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL,
                                                        UTType.jpeg.identifier as CFString, 1, nil)
else { fail("결과를 만들지 못했다") }
CGImageDestinationAddImage(destination, result, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
guard CGImageDestinationFinalize(destination) else { fail("결과를 쓰지 못했다") }

// 결과를 자른 크기로 되돌려 원본과 견준다. 초해상도가 얼굴을 새로 그렸다면 이 값이 낮다.
let back = pixels(resized(CIImage(cgImage: result), cropWidth, cropHeight), cropWidth, cropHeight)
let original = pixels(CIImage(cgImage: input), cropWidth, cropHeight)
var squared = 0.0
for index in stride(from: 0, to: back.count, by: 4) {
    for channel in 0..<3 {
        let delta = Double(back[index + channel]) - Double(original[index + channel])
        squared += delta * delta
    }
}
let mse = squared / Double(cropWidth * cropHeight * 3)
let psnr = mse == 0 ? 99.0 : 10 * log10(255 * 255 / mse)
print(String(format: "psnr=%.2f", psnr))
