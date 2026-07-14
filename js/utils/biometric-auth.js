class BiometricAuth {
    constructor() {
        this._available = false;
        this._checked = false;
    }

    async isAvailable() {
        if (this._checked) return this._available;
        this._checked = true;
        try {
            if (typeof PublicKeyCredential !== 'undefined' &&
                typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
                this._available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
            }
        } catch (e) {
            console.warn('Biometric check failed:', e.message);
            this._available = false;
        }
        return this._available;
    }

    async isEnabled() {
        try {
            const val = await db.getConfig('biometric_enabled');
            return val === 'true' && await this.isAvailable();
        } catch {
            return false;
        }
    }

    async enroll(userId, userName) {
        if (!await this.isAvailable()) {
            throw new Error('Biometric authentication not available on this device');
        }

        const challenge = new Uint8Array(32);
        crypto.getRandomValues(challenge);

        const creationOptions = {
            challenge,
            rp: { name: 'ReparApp Gestion', id: 'localhost' },
            user: {
                id: new TextEncoder().encode(userId),
                name: userName,
                displayName: userName
            },
            pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
            authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'required',
                residentKey: 'required'
            },
            timeout: 60000
        };

        try {
            const credential = await navigator.credentials.create({ publicKey: creationOptions });
            await db.setConfig('biometric_credential_id', credential.id);
            await db.setConfig('biometric_enabled', 'true');

            // Store raw credential data for verification
            const credentialData = {
                id: credential.id,
                rawId: this._arrayBufferToBase64(credential.rawId),
                type: credential.type
            };
            if (credential.response) {
                credentialData.attestationObject = this._arrayBufferToBase64(credential.response.attestationObject);
                credentialData.clientDataJSON = this._arrayBufferToBase64(credential.response.clientDataJSON);
            }
            await db.setConfig('biometric_credential_data', JSON.stringify(credentialData));
            return true;
        } catch (e) {
            console.error('Biometric enrollment failed:', e);
            throw new Error('Enrollment cancelled or failed: ' + e.message);
        }
    }

    async verify() {
        if (!await this.isAvailable()) return false;

        const credentialIdStr = await db.getConfig('biometric_credential_id');
        if (!credentialIdStr) return false;

        try {
            const challenge = new Uint8Array(32);
            crypto.getRandomValues(challenge);

            const base64 = credentialIdStr.replace(/-/g, '+').replace(/_/g, '/');
            const allowCredentials = [{
                id: Uint8Array.from(atob(base64), c => c.charCodeAt(0)),
                type: 'public-key',
                transports: ['internal']
            }];

            const assertion = await navigator.credentials.get({
                publicKey: {
                    challenge,
                    allowCredentials,
                    userVerification: 'required',
                    timeout: 60000
                }
            });

            return !!assertion;
        } catch (e) {
            console.warn('Biometric verification failed:', e.message);
            return false;
        }
    }

    async disable() {
        await db.setConfig('biometric_enabled', 'false');
        await db.setConfig('biometric_credential_id', '');
        await db.setConfig('biometric_credential_data', '');
    }

    _arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }
}

window.biometricAuth = new BiometricAuth();
