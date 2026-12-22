// 앱에 넣을 홈 무대 그림을 처음 누끼와 견준다. 둘 다 흰 바탕에 얹어 본다.
// psnr: 앱 그림을 처음 크기로 줄여 견준 값(dB). 둘 가운데 하나라도 그려진 화소를 모두 센다. 윤곽 밖 얼룩도 잡힌다.
// sharp: 처음 누끼를 앱 그림 크기로 그냥 늘린 것에 견준 윤곽 세기의 배수. 이웃 화소 초록 값 차이의 제곱을 모두 더해 나눈다.
// 큰 원본을 주면 sharpOfOriginal(앱 그림)과 beforeOfOriginal(그냥 늘린 그림)도 낸다. 세 그림이 꽉 찬 화소만 센다.
// 쓰는 법: compare-cutout <처음 누끼.png> <앱 그림.webp> [<큰 원본.png>]
import CoreImage
import Foundation
import ImageIO

func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
guard args.count == 3 || args.count == 4 else { fail("쓰는 법: compare-cutout <처음 누끼.png> <앱 그림.webp> [<큰 원본.png>]") }
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CIContext(options: [.workingColorSpace: sRGB])

func load(_ path: String) -> CIImage {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { fail("그림을 읽지 못했다: \(path)") }
    return CIImage(cgImage: image)
}

/** Lanczos 로 크기를 맞춘 화소. white 면 흰 바탕에 얹는다 */
func pixels(_ image: CIImage, _ width: Int, _ height: Int, white: Bool) -> [UInt8] {
    guard let lanczos = CIFilter(name: "CILanczosScaleTransform") else { fail("크기 맞추기 필터가 없다") }
    let extent = image.extent
    let ground = CIImage(color: .white).cropped(to: extent)
    let placed = (white ? image.composited(over: ground) : image).clampedToExtent()
    let scaleY = Double(height) / extent.height
    lanczos.setValue(placed, forKey: kCIInputImageKey)
    lanczos.setValue(scaleY, forKey: kCIInputScaleKey)
    lanczos.setValue((Double(width) / extent.width) / scaleY, forKey: kCIInputAspectRatioKey)
    guard let output = lanczos.outputImage else { fail("크기를 맞추지 못했다") }
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    context.render(output, toBitmap: &bytes, rowBytes: width * 4,
                   bounds: CGRect(x: 0, y: 0, width: width, height: height), format: .RGBA8, colorSpace: sRGB)
    return bytes
}

let first = load(args[1])
let app = load(args[2])
let (smallWidth, smallHeight) = (Int(first.extent.width), Int(first.extent.height))
let (width, height) = (Int(app.extent.width), Int(app.extent.height))

let before = pixels(first, smallWidth, smallHeight, white: true)
let back = pixels(app, smallWidth, smallHeight, white: true)
let beforeAlpha = pixels(first, smallWidth, smallHeight, white: false)
let backAlpha = pixels(app, smallWidth, smallHeight, white: false)
var squared = 0.0
var count = 0
for i in stride(from: 0, to: before.count, by: 4) where beforeAlpha[i + 3] > 0 || backAlpha[i + 3] > 0 {
    for c in 0..<3 {
        let delta = Double(back[i + c]) - Double(before[i + c])
        squared += delta * delta
    }
    count += 3
}
let mse = squared / Double(max(1, count))
let psnr = mse == 0 ? 99.0 : 10 * log10(255 * 255 / mse)

let stretched = pixels(first, width, height, white: true)
let result = pixels(app, width, height, white: true)
let stretchedAlpha = pixels(first, width, height, white: false)
let resultAlpha = pixels(app, width, height, white: false)
let original = args.count == 4 ? pixels(load(args[3]), width, height, white: false) : nil

/** 오른쪽과 아래 이웃 화소와의 초록 값 차이를 제곱해 더한다. 세 화소가 모두 꽉 찬 자리만 본다 */
func edgeEnergy(_ bytes: [UInt8]) -> Double {
    var sum = 0.0
    for y in 0..<height - 1 {
        for x in 0..<width - 1 {
            let i = (y * width + x) * 4
            let (right, below) = (i + 4, i + width * 4)
            guard [i, right, below].allSatisfy({ stretchedAlpha[$0 + 3] == 255 && resultAlpha[$0 + 3] == 255 }) else { continue }
            let dx = Double(bytes[right + 1]) - Double(bytes[i + 1])
            let dy = Double(bytes[below + 1]) - Double(bytes[i + 1])
            sum += dx * dx + dy * dy
        }
    }
    return sum
}

let (old, new) = (edgeEnergy(stretched), edgeEnergy(result))
var line = String(format: "size=%dx%d psnr=%.2f sharp=%.2f", width, height, psnr, new / old)
if let original {
    let truth = edgeEnergy(original)
    line += String(format: " beforeOfOriginal=%.2f sharpOfOriginal=%.2f", old / truth, new / truth)
}
print(line)
