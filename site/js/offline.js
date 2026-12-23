/**
 * offline.js
 * 一度開いたあとは、ネットワークがなくても使えるように準備するクラスです。
 */
class OfflineSupport {
  /**
   * @param {(message: string) => void} onStatus 準備の状況を、利用者向けの文で受け取ります。
   */
  constructor(onStatus) {
    this.onStatus = onStatus;
  }

  /**
   * サービスワーカーを登録し、辞書をブラウザに保存させます。
   * 端末がデータの節約を設定している場合は、辞書をまとめて保存せず、使った分だけを残します。
   * @returns {Promise<void>} 登録が終わると解決します。失敗しても、通常の利用には影響しません。
   */
  async start() {
    if (!('serviceWorker' in navigator)) {
      this.onStatus('このブラウザでは、オフラインでの利用に対応していません。');
      return;
    }
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data === 'dictionary-ready') this.onStatus('オフライン用の辞書を保存しました。ネットワークがなくても使えます。');
      if (event.data === 'dictionary-failed') this.onStatus('オフライン用の辞書を保存できませんでした。次に開いたときに、もう一度保存します。');
    });
    try {
      await navigator.serviceWorker.register('sw.js');
      const registration = await navigator.serviceWorker.ready;
      if (navigator.connection && navigator.connection.saveData) {
        this.onStatus('データの節約が有効なため、使った分の辞書だけを保存します。');
        return;
      }
      registration.active.postMessage('save-dictionary');
    } catch (err) {
      this.onStatus('オフラインでの利用を準備できませんでした。');
    }
  }
}
