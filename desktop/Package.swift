// swift-tools-version: 5.9
import PackageDescription
let package = Package(name: "Myselves", platforms: [.macOS(.v14)], products: [.executable(name: "Myselves", targets: ["Myselves"])], targets: [.executableTarget(name: "Myselves"), .testTarget(name: "MyselvesTests", dependencies: ["Myselves"])])
