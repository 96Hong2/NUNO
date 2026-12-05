// Apple Vision 으로 트윈 사진의 사람 마스크를 뽑는다. 머리카락 끝까지 담으려고 MediaPipe 대신 쓴다.
// 사용: swift vision-mask.swift <foreground|person> <base.jpg> <mask.png> [<base.jpg> <mask.png> ...]
// foreground: VNGenerateForegroundInstanceMaskRequest(배경과 떨어진 물체 전부), person: 사람 분할 accurate.
// 결과는 입력 사진과 같은 크기의 흑백 PNG 다(흰색이 인물).
import AppKit
import CoreImage
import Vision

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

func maskBuffer(_ cgImage: CGImage, mode: String) throws -> CVPixelBuffer {
  let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
  if mode == "person" {
    let request = VNGeneratePersonSegmentationRequest()
    request.qualityLevel = .accurate
    request.outputPixelFormat = kCVPixelFormatType_OneComponent8
    try handler.perform([request])
    guard let result = request.results?.first else { fail("사람을 찾지 못했다") }
    return result.pixelBuffer
  }
  let request = VNGenerateForegroundInstanceMaskRequest()
  try handler.perform([request])
  guard let result = request.results?.first else { fail("앞 물체를 찾지 못했다") }
  return try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
}

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 3, args.count % 2 == 1, ["foreground", "person"].contains(args[0]) else {
  fail("사용: swift vision-mask.swift <foreground|person> <base.jpg> <mask.png> ...")
}
let context = CIContext()
for index in stride(from: 1, to: args.count, by: 2) {
  let input = URL(fileURLWithPath: args[index])
  let output = URL(fileURLWithPath: args[index + 1])
  guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
        let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fail("못 읽음: \(input.path)") }
  let buffer = try maskBuffer(cgImage, mode: args[0])
  var mask = CIImage(cvPixelBuffer: buffer)
  // 사람 분할은 작은 크기로 나오므로 사진 크기로 늘린다.
  let sx = CGFloat(cgImage.width) / mask.extent.width
  let sy = CGFloat(cgImage.height) / mask.extent.height
  if sx != 1 || sy != 1 {
    mask = mask.applyingFilter("CILanczosScaleTransform", parameters: [
      kCIInputScaleKey: sy, kCIInputAspectRatioKey: sx / sy,
    ])
  }
  let rect = CGRect(x: 0, y: 0, width: cgImage.width, height: cgImage.height)
  let gray = CGColorSpaceCreateDeviceGray()
  guard let out = context.createCGImage(mask.cropped(to: rect), from: rect, format: .L8, colorSpace: gray),
        let dest = CGImageDestinationCreateWithURL(output as CFURL, "public.png" as CFString, 1, nil) else {
    fail("못 씀: \(output.path)")
  }
  CGImageDestinationAddImage(dest, out, nil)
  guard CGImageDestinationFinalize(dest) else { fail("못 씀: \(output.path)") }
  print("\(output.path) \(cgImage.width)x\(cgImage.height)")
}
