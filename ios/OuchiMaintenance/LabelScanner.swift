import AVFoundation
import OuchiCore
import SwiftUI
import VisionKit

struct LabelScanner: View {
    @Environment(\.dismiss) private var dismiss
    @State private var ready = false
    @State private var failed = false
    @State private var choices: [String] = []
    @State private var attempted = false
    let select: (String) -> Void

    var body: some View {
        NavigationStack {
            VStack {
                if failed {
                    ContentUnavailableView("カメラを使用できません", systemImage: "camera",
                        description: Text("閉じて品番を手入力できます。カメラの許可はiPhoneの設定で変更できます。"))
                } else if ready {
                    CameraReader { text in
                        choices = ProductLookup.scannedModels(text)
                        attempted = true
                    } onFailure: { failed = true }
                    .frame(minHeight: 120)
                    ScrollView {
                        VStack(spacing: 12) {
                            Text(choices.isEmpty
                                ? (attempted ? "品番を読み取れませんでした。別の文字をタップするか、閉じて手入力してください。" : "家電ラベルにカメラを向けて、品番の文字をタップしてください。")
                                : "ラベルと一致する品番を選択してください。製造番号は選ばないでください。")
                            ForEach(choices, id: \.self) { value in
                                Button(value) { select(value) }.buttonStyle(.borderedProminent)
                            }
                        }.padding()
                    }
                } else { ProgressView("カメラを確認中") }
            }
            .navigationTitle("品番の読み取り")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("閉じる") { dismiss() } } }
            .task {
                guard DataScannerViewController.isSupported else { failed = true; return }
                let permitted = await AVCaptureDevice.requestAccess(for: .video)
                if Task.isCancelled { return }
                if permitted && DataScannerViewController.isAvailable { ready = true }
                else { failed = true }
            }
        }
    }
}

private struct CameraReader: UIViewControllerRepresentable {
    let recognized: (String) -> Void
    let onFailure: () -> Void

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let reader: CameraReader
        init(_ reader: CameraReader) { self.reader = reader }
        func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            if case .text(let text) = item { reader.recognized(text.transcript) }
        }
        func dataScanner(_ dataScanner: DataScannerViewController,
                         becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            reader.onFailure()
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.text(languages: ["ja-JP", "en-US"])],
            qualityLevel: .balanced, recognizesMultipleItems: true, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        Task { @MainActor [weak scanner] in
            guard let scanner, scanner.delegate != nil else { return }
            do { try scanner.startScanning() } catch { onFailure() }
        }
        return scanner
    }
    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        controller.delegate = nil
        controller.stopScanning()
    }
}
