import CoreImage
import CoreML
import ExpoModulesCore
import ImageIO
import UniformTypeIdentifiers
import Vision

/// 원본과 누끼의 긴 변. 웹 어댑터와 같다.
private let maxSide = 1024

final class PhotoReadException: Exception, @unchecked Sendable {
  override var reason: String { "사진을 읽지 못했어요. 다른 사진을 골라 주세요" }
}

final class PhotoWriteException: Exception, @unchecked Sendable {
  override var reason: String { "사진을 저장하지 못했어요. 다시 시도해 주세요" }
}

public class GarmentVisionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GarmentVision")

    AsyncFunction("prepare") { (sourceUri: String, outDirUri: String) throws -> [String: Any] in
      try prepare(sourceUri: sourceUri, outDirUri: outDirUri)
    }
  }
}

private func fileURL(_ uri: String) -> URL {
  if let url = URL(string: uri), url.isFileURL { return url }
  return URL(fileURLWithPath: uri)
}

private func samePath(_ a: URL, _ b: URL) -> Bool {
  a.standardizedFileURL.resolvingSymlinksInPath().path
    == b.standardizedFileURL.resolvingSymlinksInPath().path
}

/// 사진 방향 값대로 세우고 긴 변을 maxSide 로 줄인 그림. 메타데이터는 따라오지 않는다.
private func uprightImage(_ url: URL) throws -> CGImage {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
    throw PhotoReadException()
  }
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: maxSide,
    kCGImageSourceShouldCacheImmediately: true,
  ]
  guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
    throw PhotoReadException()
  }
  return image
}

private func readImage(_ url: URL) throws -> CGImage {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { throw PhotoReadException() }
  return image
}

/// 속성 사전 없이 PNG 로 쓴다. 위치 정보와 촬영 정보가 남지 않는다.
private func writePNG(_ image: CGImage, to url: URL) throws {
  guard
    let destination = CGImageDestinationCreateWithURL(
      url as CFURL, UTType.png.identifier as CFString, 1, nil)
  else { throw PhotoWriteException() }
  CGImageDestinationAddImage(destination, image, nil)
  guard CGImageDestinationFinalize(destination) else { throw PhotoWriteException() }
}

/// 시뮬레이터에는 Neural Engine 이 없어 기본 장치로는 요청이 실패할 수 있다. CPU 로 돌린다.
private func preferCPU(_ request: VNRequest) {
  guard let stages = try? request.supportedComputeStageDevices else { return }
  for (stage, devices) in stages {
    let cpu = devices.first { device in
      if case .cpu = device { return true }
      return false
    }
    if let cpu { request.setComputeDevice(cpu, for: stage) }
  }
}

/// 전경 마스크로 배경을 지운 그림. 전경을 찾지 못하거나 요청이 실패하면 nil.
private func cutout(_ handler: VNImageRequestHandler) -> CGImage? {
  let request = VNGenerateForegroundInstanceMaskRequest()
  #if targetEnvironment(simulator)
    preferCPU(request)
  #endif
  do {
    try handler.perform([request])
    guard let observation = request.results?.first, !observation.allInstances.isEmpty else {
      return nil
    }
    let buffer = try observation.generateMaskedImage(
      ofInstances: observation.allInstances, from: handler, croppedToInstancesExtent: false)
    let masked = CIImage(cvPixelBuffer: buffer)
    return CIContext().createCGImage(masked, from: masked.extent)
  } catch {
    return nil
  }
}

/// 모든 얼굴을 감싸는 네모 하나. Vision 의 왼쪽 아래 원점을 왼쪽 위 원점으로 바꾼다.
private func faceBox(_ handler: VNImageRequestHandler) -> [String: Double]? {
  let request = VNDetectFaceRectanglesRequest()
  #if targetEnvironment(simulator)
    preferCPU(request)
  #endif
  guard (try? handler.perform([request])) != nil,
    let faces = request.results, let first = faces.first
  else { return nil }
  let box = faces.dropFirst().reduce(first.boundingBox) { $0.union($1.boundingBox) }
    .intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
  guard !box.isNull, box.width > 0, box.height > 0 else { return nil }
  return [
    "x": Double(box.minX),
    "y": Double(1 - (box.minY + box.height)),
    "width": Double(box.width),
    "height": Double(box.height),
  ]
}

private func prepare(sourceUri: String, outDirUri: String) throws -> [String: Any] {
  let outDir = fileURL(outDirUri)
  try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
  let originalURL = outDir.appendingPathComponent("original.png")
  let cutoutURL = outDir.appendingPathComponent("cutout.png")
  let source = fileURL(sourceUri)

  // 「다시 시도」 는 이미 다시 쓴 원본을 넘긴다. 원본은 그대로 두고 누끼만 다시 만든다.
  let image: CGImage
  if FileManager.default.fileExists(atPath: originalURL.path), samePath(source, originalURL) {
    image = try readImage(originalURL)
  } else {
    image = try uprightImage(source)
    try writePNG(image, to: originalURL)
  }

  let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
  var cutoutUri = originalURL.absoluteString
  var cutoutSource = "none"
  if let masked = cutout(handler) {
    try writePNG(masked, to: cutoutURL)
    cutoutUri = cutoutURL.absoluteString
    cutoutSource = "vision"
  } else if FileManager.default.fileExists(atPath: cutoutURL.path) {
    try FileManager.default.removeItem(at: cutoutURL)
  }

  let face: Any = faceBox(handler) ?? NSNull()
  return [
    "originalUri": originalURL.absoluteString,
    "cutoutUri": cutoutUri,
    "cutoutSource": cutoutSource,
    "face": face,
    "width": image.width,
    "height": image.height,
  ]
}
